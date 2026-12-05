import { useEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { create } from "zustand";
import { walker } from "@/game/layout";

/**
 * Keeps the game light enough for an ordinary laptop:
 * - a frame cap (60 while playing, 30 while a panel or menu is up; browsers already pause hidden tabs),
 * - a light budget (only the nearest few lights on the floor you're standing on stay on),
 * - auto quality (if frames fall short, lower the resolution, then drop the post effects and shadows),
 * - shadow maps refreshed a few times a second instead of every frame,
 * - and a ?debug=1 overlay with the numbers.
 *
 * Use it with <Canvas frameloop="demand">: <PerfDriver /> decides when a frame is drawn.
 */

/** Quality levels: resolution cap, and whether post effects and shadows run. */
export const LEVELS = [
  { dpr: 1.5, effects: true, shadows: true },
  { dpr: 1.25, effects: true, shadows: true },
  { dpr: 1.0, effects: true, shadows: false },
  { dpr: 0.85, effects: false, shadows: false },
] as const;

type Stats = { fps: number; ms: number; calls: number; tris: number; lights: number; dpr: number; gpu: string; textures: number; geometries: number };

type PerfState = {
  level: number;
  /** Dynamic resolution, 0.7..1 of the level's resolution: nudged in small steps to hold the frame rate, before
   *  anything as visible as dropping the post effects or shadows. */
  scale: number;
  idle: boolean;
  stats: Stats | null;
  setIdle: (idle: boolean) => void;
};

function startLevel(): number {
  if (typeof window === "undefined") return 0;
  try {
    const q = new URLSearchParams(window.location.search).get("quality");
    if (q === "low") return 3;
    if (q === "high") return 0;
    const saved = window.sessionStorage.getItem("drc-quality");
    if (saved !== null && Number(saved) >= 0 && Number(saved) < LEVELS.length) return Number(saved);
  } catch {
    /* fine */
  }
  // Phones start on the lighter path (1x resolution, no real-time shadows, effects kept) instead of finding out the
  // hard way: stepping down mid-play costs a stall, starting there costs nothing. Dynamic resolution does the rest.
  if (isPhone()) return 2;
  return 0;
}

/** A phone-sized touch screen (tablets and touch laptops keep the full path). */
export function isPhone(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const coarse = window.matchMedia("(pointer: coarse)").matches && !window.matchMedia("(any-pointer: fine)").matches;
    return coarse && Math.min(window.screen.width, window.screen.height) < 600;
  } catch {
    return false;
  }
}

export const usePerf = create<PerfState>((set) => ({
  level: startLevel(),
  scale: 1,
  idle: false,
  stats: null,
  setIdle: (idle) => set((s) => (s.idle === idle ? s : { idle })),
}));

function setLevel(level: number) {
  usePerf.setState({ level });
  try {
    window.sessionStorage.setItem("drc-quality", String(level));
  } catch {
    /* fine */
  }
}

export function useQuality() {
  const level = usePerf((s) => s.level);
  return LEVELS[level];
}

const SCALE_MIN = 0.7;

/** ?quality=high|low pins the level (no auto changes): for screenshots and side-by-side tests. */
const pinned = () => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("quality");

export const debugOn = () => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("debug");

/** Drives rendering for a frameloop="demand" canvas, and adapts quality to what the machine can do. */
export function PerfDriver({ maxDpr = 1.5 }: { maxDpr?: number }) {
  const { invalidate, setDpr, gl, scene, camera } = useThree();
  const level = usePerf((s) => s.level);
  const frames = useRef(0);
  const debug = useRef(debugOn());

  // Resolution follows the quality level (never above the screen's own density), times the dynamic scale below.
  const scale = usePerf((s) => s.scale);
  useEffect(() => {
    const cap = Math.min(LEVELS[level].dpr, maxDpr, window.devicePixelRatio || 1);
    setDpr(Math.max(0.6, Math.round(Math.max(0.75, cap) * scale * 100) / 100));
  }, [level, maxDpr, setDpr, scale]);

  // Shadows: off on the lower levels, and refreshed at ~15 Hz instead of every frame.
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    scene.traverse((o) => {
      const l = o as THREE.DirectionalLight;
      if (l.isDirectionalLight && l.userData.castsShadow === undefined) l.userData.castsShadow = l.castShadow;
      if (l.isDirectionalLight && l.userData.castsShadow) l.castShadow = LEVELS[level].shadows;
    });
  }, [gl, scene, level]);

  // The clock: ask for a frame when one is due.
  useEffect(() => {
    let raf = 0;
    let prev = 0;
    let vsync = 1000 / 60; // measured screen refresh interval (smoothed)
    let tick = 0;
    let shadowTick = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (prev) {
        const d = now - prev;
        if (d > 3 && d < 40) vsync += (d - vsync) * 0.05;
      }
      prev = now;
      // Draw on every Nth refresh so frames land evenly: 60 Hz -> every refresh, 120 Hz -> every 2nd, 144 Hz -> every
      // 2nd (72 fps), 75 Hz -> every one. Timing by milliseconds instead skipped refreshes unevenly (judder).
      const fps = usePerf.getState().idle ? 30 : 60;
      const every = Math.max(1, Math.round(1000 / fps / vsync));
      if (++tick % every !== 0) return;
      if (++shadowTick % 4 === 0) gl.shadowMap.needsUpdate = true;
      invalidate();
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [gl, invalidate]);

  // Test hook: how many shader programs exist (a jump mid-play means a compile stall) and the visible lights by type.
  useEffect(() => {
    (window as unknown as { __drcGl?: unknown }).__drcGl = {
      programs: () => gl.info.programs?.length ?? 0,
      // Which programs: material type and a hash of its cache key, so a test can diff before and after.
      names: () =>
        (gl.info.programs ?? []).map((p) => {
          const k = (p as unknown as { cacheKey: string; name: string }).cacheKey ?? "";
          let h = 0;
          for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) | 0;
          return `${(p as unknown as { name: string }).name}#${(h >>> 0).toString(36)}`;
        }),
      lights: () => visibleLights(scene),
      // Where named objects are: world bounds, position and rotation, for checking pivots and animations numerically.
      // Instanced things (paper sheets): each instance's position and up axis, to check they settle and stay still.
      inst: (re: string) => {
        const rx = new RegExp(re);
        const out: number[][][] = [];
        const m = new THREE.Matrix4();
        const p = new THREE.Vector3();
        const q = new THREE.Quaternion();
        const s = new THREE.Vector3();
        const n = new THREE.Vector3();
        scene.traverse((o) => {
          const im = o as THREE.InstancedMesh;
          if (!im.isInstancedMesh || !rx.test(o.name)) return;
          const list: number[][] = [];
          for (let i = 0; i < im.count; i++) {
            im.getMatrixAt(i, m);
            m.decompose(p, q, s);
            n.set(0, 0, 1).applyQuaternion(q);
            list.push([...p.toArray(), ...n.toArray()].map((v) => +v.toFixed(4)));
          }
          out.push(list);
        });
        return out;
      },
      box: (re: string) => {
        const rx = new RegExp(re);
        const out: unknown[] = [];
        const b = new THREE.Box3();
        const p = new THREE.Vector3();
        const q = new THREE.Quaternion();
        scene.traverse((o) => {
          if (!rx.test(o.name)) return;
          o.updateWorldMatrix(true, true);
          b.setFromObject(o);
          o.getWorldPosition(p);
          o.getWorldQuaternion(q);
          const r = (v: number) => +v.toFixed(3);
          out.push({ name: o.name, visible: o.visible, min: b.min.toArray().map(r), max: b.max.toArray().map(r), pos: p.toArray().map(r), quat: q.toArray().map(r) });
        });
        return out;
      },
      // What's under a screen point (normalised -1..1): nearest visible meshes, for tracking down stray geometry.
      pick: (nx: number, ny: number) => {
        const rc = new THREE.Raycaster();
        rc.setFromCamera(new THREE.Vector2(nx, ny), camera);
        return rc
          .intersectObjects(scene.children, true)
          .filter((h) => (h.object as THREE.Mesh).isMesh && h.object.visible)
          .slice(0, 4)
          .map((h) => {
            const path: string[] = [];
            for (let o: THREE.Object3D | null = h.object; o && path.length < 5; o = o.parent) path.push(o.name || o.type);
            return `${path.join(" < ")} @${h.distance.toFixed(1)}m [${h.point.toArray().map((v) => v.toFixed(1)).join(",")}]`;
          });
      },
      // Debugging looks: meshes whose name (or parent's) matches, with their material settings; and hide/show them.
      find: (re: string) => {
        const rx = new RegExp(re);
        const out: unknown[] = [];
        scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || !rx.test(`${m.name} ${m.parent?.name ?? ""}`)) return;
          const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshPhysicalMaterial;
          out.push({
            name: m.name,
            parent: m.parent?.name,
            visible: m.visible,
            type: mat.type,
            color: mat.color?.getHexString(),
            emissive: mat.emissive?.getHexString(),
            ei: mat.emissiveIntensity,
            opacity: mat.opacity,
            transparent: mat.transparent,
            map: !!mat.map,
            emap: !!mat.emissiveMap,
            lightMap: !!mat.lightMap,
            env: mat.envMapIntensity,
            rough: mat.roughness,
          });
        });
        return out;
      },
      show: (re: string, on: boolean) => {
        const rx = new RegExp(re);
        let n = 0;
        scene.traverse((o) => {
          if ((o as THREE.Mesh).isMesh && rx.test(`${o.name} ${o.parent?.name ?? ""}`)) {
            o.visible = on;
            n++;
          }
        });
        return n;
      },
      // What the frame draws, by top-level model: visible meshes, unique materials, triangles. For finding draw calls.
      census: () => {
        const out: Record<string, { meshes: number; materials: number; tris: number; shadow: number }> = {};
        const mats: Record<string, Set<string>> = {};
        for (const top of scene.children) {
          if (!top.visible) continue;
          top.traverseVisible((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            const key = (top.name || top.type) + ":" + (o.parent === top ? "" : (top.children.find((c) => c === o || c.getObjectById(o.id))?.name ?? ""));
            const r = (out[key] ??= { meshes: 0, materials: 0, tris: 0, shadow: 0 });
            r.meshes += 1;
            if (m.castShadow) r.shadow += 1;
            const g = m.geometry;
            r.tris += ((g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3) * ((m as THREE.InstancedMesh).count ?? 1);
            (mats[key] ??= new Set()).add(Array.isArray(m.material) ? "multi" : m.material.uuid);
            r.materials = mats[key].size;
          });
        }
        return out;
      },
    };
  }, [gl, scene]);

  // Count frames; the window below turns them into fps.
  useFrame(() => {
    frames.current += 1;
    if (debug.current) {
      const i = gl.info;
      i.autoReset = false;
      lastFrame.calls = i.render.calls;
      lastFrame.tris = i.render.triangles;
      i.reset();
    }
  });

  // Every 2 s: are we keeping up? Step down fast, step back up slowly, and only once.
  useEffect(() => {
    let started = performance.now();
    let lastTime = performance.now();
    let good = 0;
    let steppedUp = false;
    let lastChange = 0;
    const gpu = gpuName(gl);
    const id = window.setInterval(() => {
      const now = performance.now();
      const span = (now - lastTime) / 1000;
      lastTime = now;
      const n = frames.current;
      frames.current = 0;
      if (document.hidden || span <= 0) return;
      const fps = n / span;
      const { idle, level: lv } = usePerf.getState();
      const target = idle ? 30 : 60;
      if (debug.current) {
        usePerf.setState({
          stats: {
            fps: Math.round(fps),
            ms: Math.round((span * 1000) / Math.max(1, n)),
            calls: lastFrame.calls,
            tris: lastFrame.tris,
            lights: countLights(scene),
            dpr: +gl.getPixelRatio().toFixed(2),
            gpu,
            textures: gl.info.memory.textures,
            geometries: gl.info.memory.geometries,
          },
        });
      }
      // Give loading and shader compiles time to settle before judging.
      if (pinned()) return;
      if (now - started < 6000 || now - lastChange < 4000) return;
      // First the resolution, a few percent at a time (hard to see; keeps every effect). Up again slowly.
      const sc = usePerf.getState().scale;
      if (fps < target * 0.9 && sc > SCALE_MIN + 1e-3) {
        usePerf.setState({ scale: Math.max(SCALE_MIN, +(sc - 0.1).toFixed(2)) });
        lastChange = now - 2000;
        good = 0;
        return;
      }
      if (fps >= target * 0.97 && sc < 1) {
        good += 1;
        if (good >= 3) {
          usePerf.setState({ scale: Math.min(1, +(sc + 0.05).toFixed(2)) });
          good = 0;
        }
        return;
      }
      if (fps < target * 0.8 && lv < LEVELS.length - 1) {
        // Keep the resolution where it is (or lower) across the step: only the effects or shadows change.
        const now_ = LEVELS[lv].dpr * sc;
        usePerf.setState({ scale: Math.max(SCALE_MIN, Math.min(1, +(now_ / LEVELS[lv + 1].dpr).toFixed(2))) });
        setLevel(lv + 1);
        lastChange = now;
        good = 0;
      } else if (fps >= target * 0.97 && lv > 0 && !steppedUp) {
        good += 1;
        if (good >= 8) {
          setLevel(lv - 1);
          steppedUp = true;
          lastChange = now;
          good = 0;
        }
      } else good = 0;
    }, 2000);
    const onVisible = () => {
      if (!document.hidden) {
        started = performance.now();
        lastTime = started;
        frames.current = 0;
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [gl, scene]);

  return <LightBudget />;
}

const lastFrame = { calls: 0, tris: 0 };

function gpuName(gl: THREE.WebGLRenderer): string {
  try {
    const ctx = gl.getContext();
    const ext = ctx.getExtension("WEBGL_debug_renderer_info");
    return ext ? String(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "unknown";
  } catch {
    return "unknown";
  }
}

/** Lights the renderer will actually use this frame (itself and every parent visible), by kind. */
function visibleLights(scene: THREE.Scene) {
  const n = { point: 0, spot: 0, directional: 0, hemi: 0 };
  scene.traverseVisible((o) => {
    const l = o as THREE.Light;
    if (!l.isLight) return;
    if ((l as THREE.PointLight).isPointLight) n.point++;
    else if ((l as THREE.SpotLight).isSpotLight) n.spot++;
    else if ((l as THREE.DirectionalLight).isDirectionalLight) n.directional++;
    else if ((l as THREE.HemisphereLight).isHemisphereLight) n.hemi++;
  });
  return n;
}

function countLights(scene: THREE.Scene) {
  let n = 0;
  scene.traverseVisible((o) => {
    if ((o as THREE.Light).isLight && !(o as THREE.AmbientLight).isAmbientLight) n++;
  });
  return n;
}

/** How many point and spot lights are on at once, always: see LightBudget. */
const POINT_LIGHTS = 7;
const SPOT_LIGHTS = 2;

type Kind = "point" | "spot";
const kindOf = (o: THREE.Object3D): Kind | null =>
  (o as THREE.PointLight).isPointLight ? "point" : (o as THREE.SpotLight).isSpotLight ? "spot" : null;

/** True when every parent up to the scene is visible (the light itself aside). */
function attachedAndShown(o: THREE.Object3D, scene: THREE.Scene) {
  for (let p = o.parent; p; p = p.parent) {
    if (p === scene) return true;
    if (!p.visible) return false;
  }
  return false;
}

/**
 * Every lit pixel pays for every visible light, so keep only the nearest few point and spot lights on.
 *
 * three.js compiles each lit material for an exact number of point lights and an exact number of spot lights, and
 * recompiles every one of them when either number changes. That used to happen whenever a whole floor was shown or
 * hidden (the lobby when you step out on 14, the cab and its light when the doors close behind you), or when the
 * nearest lights went from mostly spots (the street) to all points (floor 14): a one to two second freeze, typically
 * right as you walked out of the elevator. So the counts are now held fixed every frame, just before the renderer
 * gathers its lights: the nearest usable lights of each kind are on, and when there aren't enough, unlit stand-ins
 * make up the number. Which lights are "nearest" is re-ranked once you've been on a floor for a moment.
 */
function LightBudget() {
  const { scene } = useThree();
  useEffect(() => {
    const fillers: Record<Kind, THREE.Light[]> = { point: [], spot: [] };
    const fillerGroup = new THREE.Group();
    fillerGroup.name = "LightBudget_Fillers";
    for (let i = 0; i < POINT_LIGHTS; i++) {
      const l = new THREE.PointLight(0x000000, 0, 0.001);
      fillers.point.push(l);
      fillerGroup.add(l);
    }
    for (let i = 0; i < SPOT_LIGHTS; i++) {
      const l = new THREE.SpotLight(0x000000, 0, 0.001);
      fillers.spot.push(l);
      fillerGroup.add(l);
    }
    fillerGroup.position.set(0, -500, 0);
    fillerGroup.userData.lightFillers = true;
    scene.add(fillerGroup);

    let ranked: Record<Kind, THREE.Light[]> = { point: [], spot: [] };
    const key = { floor: NaN, count: -1 };
    let steadyY = walker.y;
    let steadyFor = 0;
    const tmp = new THREE.Vector3();
    const rerank = (force: boolean) => {
      const lights: THREE.Light[] = [];
      scene.traverse((o) => {
        if (o.parent === fillerGroup) return;
        if (kindOf(o)) lights.push(o as THREE.Light);
      });
      const floor = Math.round(walker.y * 2) / 2;
      if (!force) {
        if (steadyFor < 1 && lights.length === key.count) return;
        if (floor === key.floor && lights.length === key.count) return;
      }
      key.floor = floor;
      key.count = lights.length;
      const order = lights
        .map((l) => {
          l.getWorldPosition(tmp);
          const dy = tmp.y - walker.y;
          const sameFloor = dy > -1.5 && dy < 5;
          return { l, sameFloor, d: Math.hypot(tmp.x - walker.x, tmp.z - walker.z) };
        })
        .sort((a, b) => Number(b.sameFloor) - Number(a.sameFloor) || a.d - b.d)
        .map((r) => r.l);
      ranked = { point: order.filter((l) => kindOf(l) === "point"), spot: order.filter((l) => kindOf(l) === "spot") };
    };
    rerank(true);
    const id = window.setInterval(() => {
      if (walker.y < -50) return;
      if (Math.abs(walker.y - steadyY) > 0.05) {
        steadyY = walker.y;
        steadyFor = 0;
        return;
      }
      steadyFor += 0.5;
      rerank(false);
    }, 500);

    // Runs inside renderer.render() (and compile warm-ups call it too), after everything else has set visibility for
    // the frame and before the renderer collects lights.
    const enforce = () => {
      for (const kind of ["point", "spot"] as const) {
        const max = kind === "point" ? POINT_LIGHTS : SPOT_LIGHTS;
        let on = 0;
        for (const l of ranked[kind]) {
          const use = on < max && attachedAndShown(l, scene);
          l.visible = use;
          if (use) on++;
        }
        fillers[kind].forEach((f, i) => {
          f.visible = i < max - on;
        });
      }
    };
    const before = scene.onBeforeRender;
    scene.onBeforeRender = function (...args) {
      enforce();
      before.apply(this, args);
    };
    scene.userData.keepLights = () => {
      rerank(true);
      enforce();
    };
    return () => {
      window.clearInterval(id);
      scene.onBeforeRender = before;
      delete scene.userData.keepLights;
      scene.remove(fillerGroup);
    };
  }, [scene]);
  return null;
}

let warmTarget: THREE.WebGLRenderTarget | null = null;

/**
 * Compile a scene's shaders the way play will draw them. With the effect chain on, play draws into the composer's
 * linear half-float buffer, and three keys a program on where it draws (linear vs sRGB output): a warm-up compiled
 * straight to the canvas built the wrong twin, and floor 14 then compiled again the first time you saw it. So the
 * warm-up binds a 1x1 target of the same kind while it compiles. (No tone mapping on the renderer = the chain is on.)
 */
export function compileForPlay(gl: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera, target?: THREE.Scene) {
  const composed = gl.toneMapping === THREE.NoToneMapping;
  const prev = gl.getRenderTarget();
  if (composed) {
    warmTarget ??= new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true });
    gl.setRenderTarget(warmTarget);
  }
  try {
    return gl.compileAsync(scene, camera, target ?? null);
  } finally {
    if (composed) gl.setRenderTarget(prev);
  }
}

/** Hold the light counts steady before a manual compile, so warm-ups compile the same shaders play will use. */
export function keepLights(scene: THREE.Scene) {
  const f = scene.userData.keepLights as (() => void) | undefined;
  f?.();
}

/** The ?debug=1 readout. Lives outside the canvas. */
export function PerfOverlay() {
  const [on] = useState(debugOn);
  const stats = usePerf((s) => s.stats);
  const level = usePerf((s) => s.level);
  const idle = usePerf((s) => s.idle);
  if (!on) return null;
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 z-50 rounded-lg bg-black/75 px-3 py-2 font-mono text-[11px] leading-[1.5] text-[#9fe3c0]">
      {stats ? (
        <>
          <div>
            {stats.fps} fps · {stats.ms} ms {idle ? "(reading: capped 30)" : "(capped 60)"}
          </div>
          <div>
            {stats.calls} draw calls · {Math.round(stats.tris / 1000)}k tris
          </div>
          <div>
            {stats.lights} lights · res ×{stats.dpr} · quality {LEVELS.length - level}/{LEVELS.length}
          </div>
          <div>
            {stats.textures} textures · {stats.geometries} meshes
          </div>
          <div className="max-w-[260px] truncate opacity-70">{stats.gpu}</div>
        </>
      ) : (
        "measuring…"
      )}
    </div>
  );
}
