import { useFrame, useThree } from "@react-three/fiber";
import { Beam } from "@/game/Beam";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { CastSlot, Prop, WeekBeat } from "@/content/week/types";
import type { Find } from "@/content/week/play";
import { Figure } from "@/game/draw";
import { CastActor } from "@/game/cast";
import { Human } from "@/game/human";
import { PlayerAvatar } from "@/game/PlayerAvatar";
import { blocked, slideBy, walker } from "@/game/layout";
import { makeBoom, stepBoom } from "@/game/camboom";
import { roomBlocked } from "@/game/weekplay/BakedRoom";
import { blockedIn, type RoomSet, type Spot } from "@/game/weekplay/sets";

/** Mutable per-frame player state, shared with the HUD. */
export const player = {
  x: 0,
  z: 0,
  yaw: 0,
  pitch: -0.08,
  moveX: 0,
  moveZ: 0,
  keys: new Set<string>(),
  near: false,
  moving: false,
  /** Set while something is pulled up: the walker stops moving the player. */
  frozen: false,
  /** Set while the shift is paused (you stepped away). */
  paused: false,
  /** Camera lean toward a screen (k 0..1 blends from the walking camera to this pose). */
  lean: { k: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0 },
  /** Which way the player's body faces (it turns toward where they walk), and how fast they're going. */
  face: 0,
  speed: 0,
  /** Walking velocity, eased toward the input (no instant starts or stops). */
  vx: 0,
  vz: 0,
  /** The camera pivot, trailing the body by a few centimetres. */
  cx: 0,
  cz: 0,
  pivotInit: false,
  /** How far the over-the-shoulder camera sits right now (pulled in near walls). */
  camDist: 2.6,
};

/** Over-the-shoulder camera, like Monday: behind the player, a little to the right, at head height. */
const CAM = { dist: 2.6, shoulder: 0.38, pivot: 1.68, min: 0.45 };

/** Greybox cast colours. A MetaHuman swap keys off the same slot name. */
const CAST_LOOK: Record<CastSlot, { color: string; accent: string }> = {
  "dock-runner": { color: "#c8a23a", accent: "#e8e2d0" },
  "desk-coworker": { color: "#2f3a52", accent: "#c4a574" },
  contractor: { color: "#5a6b5a", accent: "#e0e0e0" },
  "last-day": { color: "#5b4a5f", accent: "#c4a574" },
  "at-home": { color: "#7a5c48", accent: "#d9cbb5" },
  "night-desk": { color: "#1d2433", accent: "#d0b37a" },
  "admin-peer": { color: "#3d4a3f", accent: "#9fd4b0" },
  "next-desk": { color: "#5a5a3a", accent: "#c4a574" },
  caller: { color: "#333", accent: "#333" },
};

const textureCache = new Map<string, THREE.Texture>();
function loadTexture(path: string): THREE.Texture {
  const hit = textureCache.get(path);
  if (hit) return hit;
  const tex = new THREE.TextureLoader().load(`/assets/textures/${path}`);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  textureCache.set(path, tex);
  return tex;
}

/** A small screen rendered from text, for props that have no art file yet. */
export function textTexture(
  text: string,
  w: number,
  h: number,
  bg: string,
  fg: string,
  lines = 9,
): THREE.Texture {
  const key = `${text}|${w}|${h}|${bg}|${fg}|${lines}`;
  const hit = textureCache.get(key);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = fg;
  // Start at the requested size, then shrink until every wrapped line fits the sign.
  let size = Math.round(Math.min(w, h) / lines);
  let rows: string[] = [];
  for (; size > 8; size = Math.round(size * 0.9)) {
    ctx.font = `600 ${size}px Barlow Condensed, Arial Narrow, sans-serif`;
    const pad = size * 0.7;
    rows = [];
    let line = "";
    for (const word of text.split(" ")) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > w - pad * 2 && line) {
        rows.push(line);
        line = word;
      } else line = test;
    }
    if (line) rows.push(line);
    const widest = Math.max(...rows.map((r) => ctx.measureText(r).width));
    if (size * 0.8 + rows.length * size * 1.25 <= h && widest <= w - pad * 2) break;
  }
  ctx.textBaseline = "top";
  rows.forEach((r, i) => ctx.fillText(r, size * 0.7, size * 0.8 + i * size * 1.25));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(key, tex);
  return tex;
}

export function propTexture(prop: Prop, flipped: boolean): THREE.Texture | null {
  const file = flipped ? (prop.b ?? prop.a) : prop.a;
  if (file) return loadTexture(file);
  const text = flipped ? (prop.textB ?? prop.text) : prop.text;
  if (!text) return null;
  const phone = prop.kind === "phone";
  return textTexture(
    text,
    phone ? 360 : 640,
    phone ? 720 : 400,
    flipped ? "#3a1416" : "#0f1824",
    flipped ? "#ffd6cf" : "#d8e6f5",
  );
}

function windowTexture(): THREE.Texture {
  const hit = textureCache.get("__windows");
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#0b1220");
  grad.addColorStop(1, "#1b2436");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 256);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let b = 0; b < 26; b += 1) {
    const bx = b * 40 + rnd() * 10;
    const bh = 60 + rnd() * 170;
    ctx.fillStyle = "#0a0e16";
    ctx.fillRect(bx, 256 - bh, 34, bh);
    for (let i = 0; i < 40; i += 1) {
      if (rnd() > 0.38) continue;
      ctx.fillStyle = rnd() > 0.3 ? "#e9c27a" : "#9fc0e8";
      ctx.fillRect(
        bx + 3 + Math.floor(rnd() * 5) * 6,
        256 - bh + 6 + Math.floor(rnd() * (bh / 9)) * 8,
        3,
        4,
      );
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  textureCache.set("__windows", tex);
  return tex;
}

export function Room({ set }: { set: RoomSet }) {
  const { w, d, h } = set;
  const win = useMemo(() => (set.windows ? windowTexture() : null), [set.windows]);
  const wall = (
    pos: [number, number, number],
    rot: number,
    len: number,
    face: "n" | "s" | "e" | "w",
  ) =>
    set.windows === face && win ? (
      <group key={face} position={pos} rotation={[0, rot, 0]}>
        <mesh position={[0, 0, 0]}>
          <planeGeometry args={[len, h]} />
          <meshBasicMaterial map={win} toneMapped={false} />
        </mesh>
        {Array.from({ length: Math.floor(len / 2) + 1 }, (_, i) => (
          <mesh key={i} position={[-len / 2 + i * 2, 0, 0.02]}>
            <boxGeometry args={[0.08, h, 0.06]} />
            <meshStandardMaterial color="#14161b" />
          </mesh>
        ))}
      </group>
    ) : (
      <mesh key={face} position={pos} rotation={[0, rot, 0]} receiveShadow>
        <planeGeometry args={[len, h]} />
        <meshStandardMaterial color={set.wall} roughness={0.92} />
      </mesh>
    );
  return (
    <group>
      <ambientLight intensity={0.7} color={set.light} />
      <hemisphereLight args={[set.light, "#2a251e", 0.8]} />
      {[-w / 4, w / 4].map((x) =>
        [-d / 4, d / 4].map((z) => (
          <pointLight
            key={`${x}${z}`}
            position={[x, h - 0.3, z]}
            intensity={9}
            distance={10}
            decay={1.4}
            color={set.light}
          />
        )),
      )}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial color={set.floor} roughness={0.85} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, h, 0]}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial color="#1c1e22" roughness={1} />
      </mesh>
      {[-w / 4, w / 4].map((x) => (
        <mesh key={x} position={[x, h - 0.01, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.6, d * 0.5]} />
          <meshBasicMaterial color={set.light} transparent opacity={0.55} />
        </mesh>
      ))}
      {wall([0, h / 2, -d / 2], 0, w, "n")}
      {wall([0, h / 2, d / 2], Math.PI, w, "s")}
      {wall([-w / 2, h / 2, 0], Math.PI / 2, d, "w")}
      {wall([w / 2, h / 2, 0], -Math.PI / 2, d, "e")}
      {set.pieces.map((p, i) => (
        <mesh key={i} position={[p.x, (p.y ?? 0) + p.h / 2, p.z]} castShadow receiveShadow>
          <boxGeometry args={[p.w, p.h, p.d]} />
          <meshStandardMaterial
            color={p.color ?? "#3a3d44"}
            roughness={0.8}
            emissive={p.glow ?? "#000"}
            emissiveIntensity={p.glow ? 0.16 : 0}
          />
        </mesh>
      ))}
    </group>
  );
}

const PROP_SIZE: Record<Prop["kind"], [number, number]> = {
  screen: [0.96, 0.54],
  laptop: [0.5, 0.32],
  phone: [0.17, 0.36],
  badge: [0.2, 0.2],
  paper: [0.3, 0.3],
  drive: [0.08, 0.04],
};

/** Where the player stands to use a spot, and where the gold ring goes. */
export function approach(spot: Spot) {
  return { x: spot.ax ?? spot.x, z: spot.az ?? spot.z + 0.9 };
}

/** One beat's prop at its spot, with a column of light where the player stands when it's the live beat. */
export function BeatProp({
  beat,
  set,
  flipped,
  live,
  shakeAt = 0,
  held = false,
}: {
  beat: WeekBeat;
  set: RoomSet;
  flipped: boolean;
  live: boolean;
  shakeAt?: number;
  held?: boolean;
}) {
  const spot = set.spots[beat.spot];
  const tex = beat.prop ? propTexture(beat.prop, flipped) : null;
  const shaker = useRef<THREE.Group>(null);
  useFrame(({ invalidate }) => {
    const g = shaker.current;
    if (!g) return;
    const age = (performance.now() - shakeAt) / 1000;
    const calm = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const k = shakeAt && age < 1.4 && !calm ? (1 - age / 1.4) * 0.012 : 0;
    // The canvas draws on demand: keep frames coming until the buzz has died, or the prop froze mid-shake, off its spot.
    if (k > 0) invalidate();
    g.position.set(
      Math.sin(age * 90) * k,
      Math.abs(Math.sin(age * 60)) * k * 0.6,
      Math.cos(age * 75) * k,
    );
  });
  if (!spot) return null;
  const kind = beat.prop?.kind ?? "screen";
  const [pw, ph] = PROP_SIZE[kind];
  const onMonitor = !!spot.monitor && kind === "screen";
  const floor = set.harbor?.y ?? 0;
  const at = approach(spot);
  const flat = kind === "paper" || kind === "badge";
  return (
    <group>
      {beat.prop && !onMonitor && !held && (
        <group
          position={[spot.x, spot.py, spot.z]}
          rotation={[0, spot.face ?? Math.atan2(at.x - spot.x, at.z - spot.z), 0]}
        >
          <group ref={shaker}>
            <group
              // A page or badge lies nearly flat, tipped a little toward you to read, its near edge resting on the
              // desk (tipped 20 degrees about its middle, one edge sank 4 cm into the desk and the other floated).
              position={[0, flat ? ((ph + 0.02) / 2) * Math.sin(FLAT_TIP) + 0.003 : ph / 2 + 0.02, 0]}
              rotation={[flat ? -Math.PI / 2 + FLAT_TIP : -0.12, 0, 0]}
            >
              <mesh castShadow>
                <boxGeometry args={[pw + 0.02, ph + 0.02, kind === "paper" ? 0.003 : 0.012]} />
                <meshStandardMaterial
                  color={kind === "paper" ? "#e9e4d8" : "#0e1014"}
                  roughness={kind === "paper" ? 0.9 : 0.35}
                  metalness={kind === "paper" ? 0 : 0.4}
                />
              </mesh>
              <mesh position={[0, 0, kind === "paper" ? 0.002 : 0.0065]}>
                <planeGeometry args={[pw, ph]} />
                <meshBasicMaterial
                  map={tex ?? undefined}
                  color={tex ? "#ffffff" : "#1a2230"}
                  toneMapped={false}
                />
              </mesh>
              {kind === "laptop" && (
                <mesh position={[0, -ph / 2 - 0.01, 0.16]} rotation={[Math.PI / 2 - 0.12, 0, 0]}>
                  <boxGeometry args={[pw + 0.02, 0.3, 0.014]} />
                  <meshStandardMaterial color="#1c1f25" roughness={0.4} metalness={0.5} />
                </mesh>
              )}
            </group>
          </group>
          {/* No lights here on purpose: adding or removing a light recompiles every material in the tower. */}
        </group>
      )}
      {live && (
        <group position={[at.x, floor, at.z]}>
          <Beam height={2.5} radius={0.42} />
        </group>
      )}
    </group>
  );
}

/** Greybox stand-in for a cast slot. Turns to face the player. */
export function CastFigure({
  slot,
  x,
  z,
  y = 0,
  talking = false,
}: {
  slot: CastSlot;
  x: number;
  z: number;
  y?: number;
  talking?: boolean;
}) {
  const ref = useRef<THREE.Group>(null);
  const look = CAST_LOOK[slot];
  useFrame((_, dt) => {
    if (!ref.current) return;
    const target = Math.atan2(player.x - x, player.z - z);
    let diff = target - ref.current.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    ref.current.rotation.y += diff * Math.min(1, dt * 3);
  });
  return (
    <group ref={ref} position={[x, y, z]} userData={{ cast: slot }}>
      <CastActor
        slot={slot}
        talking={talking}
        fallback={<Figure color={look.color} accent={look.accent} />}
      />
    </group>
  );
}

/** The player's own body, as on Monday. Hidden when the camera is pulled in tight or leaning into a screen. */
export function PlayerBody({ floor = 0 }: { floor?: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    g.position.set(player.x, floor, player.z);
    g.rotation.y = player.face;
    g.visible = player.camDist > 0.9 && player.lean.k < 0.5;
  });
  return (
    <group ref={ref}>
      <PlayerAvatar
        speedOf={() => player.speed}
        fallback={<Human gait="idle" tint="#1e3a6e" hair="#8a5a32" speedOf={() => player.speed} />}
      />
    </group>
  );
}

/** Over-the-shoulder walker. W forward, S back, A strafe left, D strafe right, drag to look. */
/** Something optional the player can use when standing within r of (x, z). */
export type Nearby = { id: string; x: number; z: number; r: number };

const probe = new THREE.Raycaster();

export function Walker({
  set,
  target,
  onNear,
  items = [],
  onItem,
}: {
  set: RoomSet;
  target: { x: number; z: number; lx?: number; ly?: number; lz?: number } | null;
  onNear: (near: boolean) => void;
  items?: Nearby[];
  onItem?: (id: string | null) => void;
}) {
  const { camera, scene } = useThree();
  const lastNear = useRef(false);
  const lastItem = useRef<string | null>(null);
  const boom = useRef(makeBoom(CAM.dist));
  useEffect(() => {
    camera.rotation.order = "YXZ";
  }, [camera]);
  useEffect(() => {
    // Test hook for automated play-throughs: read the live target and move the player.
    (window as unknown as { __drc?: unknown }).__drc = {
      player,
      target,
      // Free-space probe for placing set dressing: true where a walker of radius r can't stand.
      blocked: (x: number, z: number, r = 0.05) =>
        set.harbor
          ? blocked(x, z, set.harbor.y, r)
          : set.baked
            ? roomBlocked(x, z, 0, r)
            : blockedIn(set, x, z),
      // Top surface under (x, z), searching down from `from`: for setting props on desks and counters.
      height: (x: number, z: number, from = (set.harbor?.y ?? 0) + 2.2) => {
        probe.set(new THREE.Vector3(x, from, z), new THREE.Vector3(0, -1, 0));
        const hit = probe
          .intersectObjects(scene.children, true)
          .find((h) => (h.object as THREE.Mesh).isMesh && h.object.visible);
        return hit ? { y: +hit.point.y.toFixed(3), name: hit.object.name } : null;
      },
    };
  }, [target, set, scene]);
  // Priority -1: move the player and place the camera before anything else this frame reads player.x/z (the body,
  // the cast turning to face you). Run after them, the body was drawn where you were a frame ago while the camera was
  // already where you are, so it shook against the view whenever you walked.
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const k = player.keys;
    let fwd =
      (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
    let side = (k.has("KeyD") ? 1 : 0) - (k.has("KeyA") ? 1 : 0);
    const turn = (k.has("ArrowRight") ? 1 : 0) - (k.has("ArrowLeft") ? 1 : 0);
    player.yaw -= turn * dt * 2.2;
    fwd += -player.moveZ;
    side += player.moveX;
    if (player.frozen || player.paused) {
      fwd = 0;
      side = 0;
    }
    const len = Math.hypot(fwd, side);
    if (len > 1) {
      fwd /= len;
      side /= len;
    }
    const speed = 2.6;
    const sin = Math.sin(player.yaw);
    const cos = Math.cos(player.yaw);
    // Camera looks down -Z at yaw 0. Forward is (-sin, -cos); right is (cos, -sin).
    const wantX = (-sin * fwd + cos * side) * speed;
    const wantZ = (-cos * fwd - sin * side) * speed;
    // Ease toward the asked-for velocity: about 0.2 s to get going, 0.15 s to stop.
    const speeding = wantX * wantX + wantZ * wantZ > player.vx * player.vx + player.vz * player.vz;
    const ease = 1 - Math.exp(-(speeding ? 11 : 15) * dt);
    player.vx += (wantX - player.vx) * ease;
    player.vz += (wantZ - player.vz) * ease;
    if (len <= 0.1 && player.vx * player.vx + player.vz * player.vz < 0.0025) {
      player.vx = 0;
      player.vz = 0;
    }
    const floor = set.harbor?.y ?? 0;
    const hit = (x: number, z: number) =>
      set.harbor
        ? blocked(x, z, floor, 0.26)
        : set.baked
          ? roomBlocked(x, z, floor, 0.26)
          : blockedIn(set, x, z);
    const ox = player.x;
    const oz = player.z;
    const next = slideBy(hit, ox, oz, player.vx * dt, player.vz * dt);
    player.x = next.x;
    player.z = next.z;
    const dx = player.x - ox;
    const dz = player.z - oz;
    if (dt > 0) {
      player.vx = dx / dt;
      player.vz = dz / dt;
    }
    // The body turns toward where it's walking; standing still, it keeps facing the way it was.
    const moved = dt > 0 ? Math.hypot(dx, dz) / dt : 0;
    player.speed = moved > 0.08 ? moved : 0;
    if (player.speed > 0.08) {
      const want = Math.atan2(dx, dz);
      let d = want - player.face;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      player.face += d * (1 - Math.exp(-10 * dt));
    }
    walker.x = player.x;
    walker.y = floor;
    walker.z = player.z;
    // Orbit a point at head height over the right shoulder, looking where the player looks. Pull in when a wall
    // or desk is between the player and the camera (marching the floor plan, cheaper than a raycast every frame).
    const cp = Math.cos(player.pitch);
    const fx = -sin * cp,
      fy = Math.sin(player.pitch),
      fz = -cos * cp;
    // The pivot trails the body a touch (snaps if the player was moved by a script or a teleport).
    if (!player.pivotInit || Math.hypot(player.x - player.cx, player.z - player.cz) > 2) {
      player.cx = player.x;
      player.cz = player.z;
      player.pivotInit = true;
    } else {
      const kp = 1 - Math.exp(-18 * dt);
      player.cx += (player.x - player.cx) * kp;
      player.cz += (player.z - player.cz) * kp;
    }
    const px = player.cx + cos * CAM.shoulder,
      pz = player.cz - sin * CAM.shoulder,
      py = floor + CAM.pivot;
    // Where the first wall starts along the boom (floor-plan march, then a short binary search to find its edge).
    let wall = Infinity;
    for (let i = 1; i <= 12; i++) {
      const t = (CAM.dist * i) / 12;
      if (hit(px - fx * t, pz - fz * t)) {
        let lo = (CAM.dist * (i - 1)) / 12;
        let hi = t;
        for (let n = 0; n < 5; n++) {
          const mid = (lo + hi) / 2;
          if (hit(px - fx * mid, pz - fz * mid)) hi = mid;
          else lo = mid;
        }
        wall = lo;
        break;
      }
    }
    const ceiling = set.h ? floor + set.h - 0.15 : Infinity;
    if (fy < 0) wall = Math.min(wall, (ceiling - py) / -fy + 0.3);
    // Pull in fast, hold, ease back out slowly (camboom.ts): walking along a wall no longer pumps the zoom.
    const soft = wall < Infinity ? Math.max(CAM.min, wall - 0.3) : CAM.dist;
    const hard = wall < Infinity ? Math.max(CAM.min, wall - 0.12) : CAM.dist;
    player.camDist = stepBoom(boom.current, CAM.dist, soft, hard, dt);
    camera.position.set(
      px - fx * player.camDist,
      py - fy * player.camDist,
      pz - fz * player.camDist,
    );
    camera.rotation.set(player.pitch, player.yaw, 0);
    const lean = player.lean;
    if (lean.k > 0.001) {
      const e = lean.k * lean.k * (3 - 2 * lean.k);
      camera.position.set(
        camera.position.x + (lean.x - camera.position.x) * e,
        camera.position.y + (lean.y - camera.position.y) * e,
        camera.position.z + (lean.z - camera.position.z) * e,
      );
      let dy = lean.yaw - player.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      camera.rotation.set(player.pitch + (lean.pitch - player.pitch) * e, player.yaw + dy * e, 0);
    }
    const near = !!target && Math.hypot(player.x - target.x, player.z - target.z) < 1.2;
    player.moving = player.speed > 0.08;
    if (near !== lastNear.current) {
      lastNear.current = near;
      player.near = near;
      onNear(near);
    }
    // Things sit close together (a printer beside a shredder beside a bin), so the one you're
    // looking at wins over the one that happens to be a few centimetres nearer. The beat wins
    // whenever it's in reach, unless you've clearly turned to look at something else.
    let item: string | null = null;
    if (onItem) {
      const fx = -Math.sin(player.yaw),
        fz = -Math.cos(player.yaw);
      const facingTo = (x: number, z: number) => {
        const dx = x - player.x,
          dz = z - player.z;
        const d = Math.hypot(dx, dz);
        return d < 0.05 ? 1 : (dx * fx + dz * fz) / d;
      };
      const beatFacing =
        near && target ? facingTo(target.lx ?? target.x, target.lz ?? target.z) : -Infinity;
      let best = Infinity;
      for (const it of items) {
        const d = Math.hypot(it.x - player.x, it.z - player.z);
        if (d >= it.r) continue;
        const facing = facingTo(it.x, it.z);
        if (near && (facing < 0.75 || facing < beatFacing + 0.3)) continue;
        const score = d + 1.6 * (1 - facing);
        if (score < best) {
          best = score;
          item = it.id;
        }
      }
    }
    if (item !== lastItem.current) {
      lastItem.current = item;
      onItem?.(item);
    }
  }, -1);
  return null;
}

/** Posters and signs for a set, hung on the tower's walls. */
const FLAT_TIP = 0.14;

export function Decor({ set }: { set: RoomSet }) {
  if (!set.decor?.length) return null;
  return (
    <group>
      {set.decor.map((d) => (
        <mesh key={d.file ?? d.text?.body} position={[d.x, d.y, d.z]} rotation={[0, d.face, 0]}>
          <planeGeometry args={[d.w, d.h]} />
          <meshStandardMaterial
            map={
              d.text
                ? textTexture(
                    d.text.body,
                    Math.round(1024 * Math.min(1, d.w / d.h)),
                    Math.round(1024 * Math.min(1, d.h / d.w)),
                    d.text.bg,
                    d.text.fg,
                    d.text.lines,
                  )
                : loadTexture(d.file!)
            }
            roughness={0.8}
            polygonOffset
            polygonOffsetFactor={-2}
            // Units too: the factor alone does nothing for a poster seen square-on, and it flickered with the wall.
            polygonOffsetUnits={-4}
          />
        </mesh>
      ))}
    </group>
  );
}

const FIND_SIZE: Record<Find["kind"], [number, number, string, string]> = {
  sticky: [0.075, 0.075, "#f3dc5a", "#2a2410"],
  badge: [0.086, 0.054, "#f4f1ea", "#18202c"],
  paper: [0.21, 0.297, "#f2efe8", "#1d1d1d"],
  usb: [0.055, 0.02, "#1f6fd1", "#ffffff"],
  tablet: [0.24, 0.17, "#0f1824", "#d8e6f5"],
  flyer: [0.21, 0.297, "#ffe14a", "#151515"],
  board: [0.42, 0.2, "#fbfbf8", "#1f4fa8"],
  // After Hours' Dry Run files: a manila folder, same material as every other find.
  folder: [0.23, 0.3, "#d6b072", "#2b2012"],
};

/** A small security slip-up placed in the room. Glints now and then until it's found. */
export function FindProp({ find, found }: { find: Find; found: boolean }) {
  const glint = useRef<THREE.Mesh>(null);
  const [w, h, bg, fg] = FIND_SIZE[find.kind];
  const big = 1;
  const tex = useMemo(() => {
    const scale = find.kind === "usb" ? 256 : 512;
    return textTexture(
      find.text,
      Math.round(scale * (w / Math.max(w, h))),
      Math.round(scale * (h / Math.max(w, h))),
      bg,
      fg,
    );
  }, [find, w, h, bg, fg]);
  useFrame(({ clock }) => {
    if (!glint.current) return;
    // A glint every few seconds. Within a few metres (same floor) it glints more often and bigger, so a find is
    // something you notice by walking past it, not something you have to already know about.
    const d =
      Math.abs(walker.y - find.y) < 3 ? Math.hypot(walker.x - find.x, walker.z - find.z) : Infinity;
    const close = d < 4.5 ? 1 - Math.max(0, (d - 1.5) / 3) : 0;
    const period = 2.6 - close * 1.1;
    const t = (clock.elapsedTime + find.x) % period;
    const k = found ? 0 : t < 0.6 ? Math.sin((t / 0.6) * Math.PI) : 0;
    glint.current.scale.setScalar((0.6 + k * 1.6) * (1 + close * 0.7));
    (glint.current.material as THREE.MeshBasicMaterial).opacity = k;
  });
  const pw = w * big;
  const ph = h * big;
  return (
    <group position={[find.x, find.y, find.z]} rotation={[0, find.face ?? 0, 0]}>
      <group rotation={[find.flat ? -Math.PI / 2 : 0, 0, 0]}>
        {find.kind === "usb" ? (
          <mesh position={[0, 0, 0.006]}>
            <boxGeometry args={[pw, ph, 0.012]} />
            <meshStandardMaterial map={tex} roughness={0.5} />
          </mesh>
        ) : (
          <mesh position={[0, 0, 0.002]}>
            <planeGeometry args={[pw, ph]} />
            <meshStandardMaterial
              map={tex}
              roughness={0.8}
              side={THREE.DoubleSide}
              emissive="#ffffff"
              emissiveMap={tex}
              emissiveIntensity={find.kind === "tablet" ? 0.9 : 0.12}
            />
          </mesh>
        )}
        <mesh ref={glint} position={[pw * 0.3, ph * 0.3, 0.02]}>
          <planeGeometry args={[0.06, 0.06]} />
          <meshBasicMaterial
            map={sparkTexture()}
            transparent
            opacity={0}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}

let spark: THREE.Texture | null = null;
function sparkTexture(): THREE.Texture {
  if (spark) return spark;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,240,200,0.6)");
  g.addColorStop(1, "rgba(255,240,200,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.fillRect(30, 4, 4, 56);
  ctx.fillRect(4, 30, 56, 4);
  spark = new THREE.CanvasTexture(c);
  return spark;
}

/** A quick ring of light where the player just poked something. Remount with a new key to replay. */
export function Poke({ x, y, z }: { x: number; y: number; z: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const born = useRef<number | null>(null);
  useFrame(({ camera, invalidate }) => {
    const m = ref.current;
    if (!m) return;
    const now = performance.now() / 1000;
    born.current ??= now;
    const k = Math.min(1, (now - born.current) / 0.7);
    if (k < 1) invalidate();
    m.quaternion.copy(camera.quaternion);
    m.scale.setScalar(0.15 + k * 0.5);
    (m.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
  });
  return (
    <mesh ref={ref} position={[x, y, z]}>
      <ringGeometry args={[0.8, 1, 40]} />
      <meshBasicMaterial
        color="#e7c48a"
        transparent
        opacity={0.9}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </mesh>
  );
}

/** A red warning pulse where something just went wrong: three beats over about two seconds. */
export function Alarm({ x, y, z }: { x: number; y: number; z: number }) {
  const ring = useRef<THREE.Mesh>(null);
  const glow = useRef<THREE.Mesh>(null);
  const born = useRef<number | null>(null);
  useFrame(({ camera, invalidate }) => {
    const now = performance.now() / 1000;
    born.current ??= now;
    const t = now - born.current;
    const alive = t < 2.4;
    if (alive) invalidate();
    const beat = alive ? Math.max(0, Math.sin((t / 0.8) * Math.PI * 2 - Math.PI / 2)) : 0;
    const fade = alive ? 1 - t / 2.4 : 0;
    if (ring.current) {
      ring.current.quaternion.copy(camera.quaternion);
      ring.current.scale.setScalar(0.25 + ((t % 0.8) / 0.8) * 0.45);
      (ring.current.material as THREE.MeshBasicMaterial).opacity =
        0.85 * fade * (1 - (t % 0.8) / 0.8);
    }
    if (glow.current) {
      glow.current.quaternion.copy(camera.quaternion);
      (glow.current.material as THREE.MeshBasicMaterial).opacity = 0.55 * beat * fade;
    }
  });
  return (
    <group position={[x, y, z]}>
      <mesh ref={glow}>
        <planeGeometry args={[0.9, 0.9]} />
        <meshBasicMaterial
          map={glowTexture()}
          color="#ff2a1a"
          transparent
          opacity={0}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh ref={ring}>
        <ringGeometry args={[0.85, 1, 40]} />
        <meshBasicMaterial
          color="#ff3b2b"
          transparent
          opacity={0}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

let glowTex: THREE.Texture | null = null;
function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

const SHEETS = 12;

let paperMat: THREE.MeshStandardMaterial | null = null;
/** One paper material for every burst, so the warm-up below compiles the exact program a burst draws with. */
function paperMaterial() {
  paperMat ??= new THREE.MeshStandardMaterial({
    color: "#f2efe8",
    roughness: 0.9,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  return paperMat;
}
let puffMat: THREE.MeshStandardMaterial | null = null;
function puffMaterial() {
  puffMat ??= new THREE.MeshStandardMaterial({ color: "#e9edf0", roughness: 1 });
  return puffMat;
}

/**
 * Never drawn: a sheet and a puff ball that sit hidden in the scene from the start, so the world warm-up compiles their
 * shaders. Without it the first printer burst compiled a new program mid-play (a visible hitch on a phone).
 */
function BurstWarmup() {
  return (
    <group visible={false}>
      <instancedMesh args={[undefined, paperMaterial(), 1]} frustumCulled={false}>
        <planeGeometry args={[0.21, 0.297]} />
      </instancedMesh>
      <mesh material={puffMaterial()} frustumCulled={false}>
        <icosahedronGeometry args={[1, 1]} />
      </mesh>
    </group>
  );
}

const PAPER_G = 2.2;
const PAPER_DRAG = 0.35;

/** Height of a sheet above where it started, t seconds after it left: thrown up, then a slow flutter down with drag. */
function sheetRise(up: number, t: number) {
  return up * t - PAPER_G * t * t * 0.5 - Math.max(0, t - 0.6) * PAPER_DRAG;
}

/** Sheets of paper thrown out of something and fluttering to the floor, where they settle and lie still. */
/** dir: the way they fly, radians in the floor plane (cos → x, sin → z). Defaults to +Z, out into the room. */
export function Papers({
  x,
  y,
  z,
  floor,
  dir = Math.PI / 2,
}: {
  x: number;
  y: number;
  z: number;
  floor: number;
  dir?: number;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const born = useRef<number | null>(null);
  const settled = useRef(false);
  const seeds = useMemo(
    () =>
      Array.from({ length: SHEETS }, (_, i) => {
        const up = 1.4 + ((i * 31) % 10) / 8;
        const spin = 2 + (i % 5);
        const a = dir + (i / (SHEETS - 1) - 0.5) * 2.0 + Math.sin(i * 7.3) * 0.15;
        // When it reaches the floor (found once by stepping the same curve the flight uses).
        const drop = y - floor;
        let land = 0;
        while (land < 12 && drop + sheetRise(up, land) > 0) land += 1 / 240;
        return {
          a,
          v: 0.6 + ((i * 53) % 10) / 12,
          up,
          spin,
          delay: i * 0.07,
          land,
          // Each sheet lies a hair above the last, so overlapping sheets (and the floor) never z-fight.
          rest: floor + 0.004 + i * 0.0011,
        };
      }),
    [dir, y, floor],
  );
  const dummy = useMemo(() => {
    const o = new THREE.Object3D();
    // Yaw about the world vertical, then tip: a sheet lying on the floor stays flat whatever its heading. (The default
    // XYZ order turned a landed sheet's yaw into a tumble, so pages on the floor kept rolling over forever.)
    o.rotation.order = "YXZ";
    return o;
  }, []);
  useFrame(({ invalidate }) => {
    const m = mesh.current;
    if (!m || settled.current) return;
    // The canvas only draws on demand, so its clock sits idle and then jumps. Wall-clock time, and
    // ask for frames until the last sheet has landed.
    const now = performance.now() / 1000;
    // Reduced motion: no flight, the pages are simply on the floor where they would have landed.
    born.current ??=
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? now - 60 : now;
    const t0 = now - born.current;
    invalidate();
    let flying = 0;
    for (let i = 0; i < SHEETS; i += 1) {
      const s = seeds.at(i)!;
      const t = Math.min(s.land, Math.max(0, t0 - s.delay));
      if (t0 - s.delay < s.land) flying += 1;
      const out = s.v * (1 - Math.exp(-t * 1.6));
      const h = y + sheetRise(s.up, t);
      // Lay it down over the last quarter second before it touches, instead of snapping flat on contact.
      const k = Math.min(1, Math.max(0, (t - (s.land - 0.25)) / 0.25));
      const flat = k * k * (3 - 2 * k);
      const py = t >= s.land ? s.rest : Math.max(s.rest, h);
      dummy.position.set(
        x + Math.cos(s.a) * out,
        t0 < s.delay ? -999 : py,
        z + Math.sin(s.a) * out,
      );
      const tipX = Math.sin(t * s.spin) * 1.2;
      const tipZ = Math.cos(t * s.spin) * 0.8;
      dummy.rotation.set(
        tipX + (-Math.PI / 2 - tipX) * flat,
        s.a + t * s.spin * 0.6,
        tipZ * (1 - flat),
      );
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
    // Every sheet is down: they lie still from here on, and nothing more is computed for them.
    if (flying === 0) settled.current = true;
  });
  return (
    <instancedMesh
      ref={mesh}
      name="Papers"
      args={[undefined, paperMaterial(), SHEETS]}
      frustumCulled={false}
    >
      <planeGeometry args={[0.21, 0.297]} />
    </instancedMesh>
  );
}

const PUFFS = 18;

/** A small cloud: steam from the coffee machine, powder from a tested extinguisher. Gone in about 3 s. */
export function Puff({ x, y, z }: { x: number; y: number; z: number }) {
  const balls = useRef<(THREE.Mesh | null)[]>([]);
  const born = useRef<number | null>(null);
  const seeds = useMemo(
    () =>
      Array.from({ length: PUFFS }, (_, i) => ({
        a: (i / PUFFS) * Math.PI * 2 + Math.sin(i * 3.1),
        v: 0.2 + ((i * 37) % 10) / 26,
        up: 0.25 + ((i * 17) % 10) / 14,
        s: 0.05 + ((i * 29) % 10) / 110,
      })),
    [],
  );
  useFrame(({ invalidate }) => {
    // The canvas draws on demand: keep asking for frames until the cloud is gone, on wall-clock time.
    const now = performance.now() / 1000;
    born.current ??= now;
    const t = now - born.current;
    if (t < 3) invalidate();
    // Swells, drifts up, then shrinks away.
    const fade = t < 1.6 ? 1 : Math.max(0, 1 - (t - 1.6) / 1.2);
    seeds.forEach((p, i) => {
      const m = balls.current[i];
      if (!m) return;
      const out = p.v * (1 - Math.exp(-t * 2.2));
      m.position.set(
        x + Math.cos(p.a) * out,
        y + p.up * (1 - Math.exp(-t * 1.4)),
        z + Math.sin(p.a) * out,
      );
      m.scale.setScalar(Math.max(0.0001, p.s * (1 + t * 1.6) * fade));
    });
  });
  return (
    <group>
      {seeds.map((_, i) => (
        <mesh
          key={i}
          ref={(m) => {
            balls.current[i] = m;
          }}
          position={[x, y, z]}
          scale={0.0001}
          material={puffMaterial()}
        >
          <icosahedronGeometry args={[1, 1]} />
        </mesh>
      ))}
    </group>
  );
}

/** A small gold dot over each thing you can poke, shown when you're near and until you've poked it. */
export function ToyDots({
  toys,
  poked,
  player: who,
}: {
  toys: { id: string; x: number; y: number; z: number }[];
  poked: Record<string, number | true>;
  player: () => { x: number; z: number; y?: number };
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const col = useMemo(() => new THREE.Color(), []);
  useFrame(({ clock, camera }) => {
    const m = mesh.current;
    if (!m) return;
    const p = who();
    toys.forEach((t, i) => {
      const d = Math.hypot(p.x - t.x, p.z - t.z);
      const level = p.y === undefined || Math.abs(t.y - p.y) < 3.2;
      const show = !poked[t.id] && d < 6.5 && level;
      const near = THREE.MathUtils.clamp((6.5 - d) / 2.5, 0, 1);
      dummy.position.set(t.x, t.y + 0.55 + Math.sin(clock.elapsedTime * 2.2 + i) * 0.04, t.z);
      dummy.quaternion.copy(camera.quaternion);
      dummy.scale.setScalar(show ? 1 : 0.0001);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      const a = show ? 0.5 + 0.5 * near : 0;
      m.setColorAt(i, col.setRGB(0.91 * a, 0.77 * a, 0.54 * a));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    if (!m.userData.colored) {
      m.userData.colored = true;
      (m.material as THREE.Material).needsUpdate = true;
    }
  });
  if (!toys.length) return <BurstWarmup />;
  return (
    <>
      <BurstWarmup />
      <instancedMesh key={toys.length} ref={mesh} args={[undefined, undefined, toys.length]}>
        <planeGeometry args={[0.15, 0.15]} />
        <meshBasicMaterial
          map={sparkTexture()}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </instancedMesh>
    </>
  );
}

/* ---------------------------------------------------------------- pulling a prop up to look at it */

/** Props you pick up and hold; everything else (screens, laptops) you lean in to read. */
export function heldKind(prop: Prop | undefined): boolean {
  return (
    !!prop &&
    (prop.kind === "phone" ||
      prop.kind === "badge" ||
      prop.kind === "paper" ||
      prop.kind === "drive")
  );
}

/** The verb on the Space prompt for a beat's prop. */
export function propVerb(prop: Prop | undefined): string {
  if (!prop) return "LOOK";
  if (prop.kind === "phone") return "PICK UP";
  if (prop.kind === "badge") return "CHECK BADGE";
  if (prop.kind === "paper") return "PICK UP";
  if (prop.kind === "drive") return "PICK UP";
  return "LOOK";
}

const HOLD_DIST: Record<Prop["kind"], number> = {
  phone: 0.44,
  badge: 0.36,
  paper: 0.46,
  drive: 0.19,
  screen: 0.6,
  laptop: 0.5,
};
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

/**
 * When a beat opens, its prop comes to you: a phone, badge, page or drive lifts off the desk into your
 * hand (and turns over if there's something on the back); a screen or laptop pulls the camera in to read
 * it. It all goes back when the decision is made. The panel shows the question beside it.
 */
export function Inspect({
  beat,
  set,
  flipped,
  open,
}: {
  beat: WeekBeat;
  set: RoomSet;
  flipped: boolean;
  open: boolean;
}) {
  const { camera, size } = useThree();
  const group = useRef<THREE.Group>(null);
  const card = useRef<THREE.Group>(null);
  const st = useRef({ k: 0, turn: 0, t: 0 });
  const spot = set.spots[beat.spot];
  const prop = beat.prop;
  const hold = heldKind(prop);
  const front = useMemo(() => (prop ? propTexture(prop, false) : null), [prop]);
  const back = useMemo(() => (prop ? propTexture(prop, true) : null), [prop]);
  const kind = prop?.kind ?? "screen";
  const [pw, ph] = PROP_SIZE[kind];

  useEffect(
    () => () => {
      player.frozen = false;
      player.lean.k = 0;
    },
    [],
  );

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const s = st.current;
    s.t += dt;
    const target = open ? 1 : 0;
    s.k += (target - s.k) * Math.min(1, dt * (open ? 5.5 : 7));
    if (Math.abs(target - s.k) < 0.002) s.k = target;
    player.frozen = open;
    if (!spot || !prop) return;
    const at = approach(spot);
    const wide = size.width / size.height > 1.15;

    if (!hold) {
      // Lean toward the screen. Monitors carry the art on the mesh; laptops sit at the spot.
      const dx = at.x - spot.x;
      const dz = at.z - spot.z;
      const len = Math.hypot(dx, dz) || 1;
      const dist = HOLD_DIST[kind];
      const lookY = spot.monitor ? spot.py + 0.16 : spot.py + ph / 2 + 0.05;
      const cx = spot.x + (dx / len) * dist;
      const cz = spot.z + (dz / len) * dist;
      const cy = lookY + (spot.monitor ? 0.04 : 0.22);
      const yaw = Math.atan2(-(spot.x - cx), -(spot.z - cz));
      const pitch = Math.atan2(lookY - cy, Math.hypot(spot.x - cx, spot.z - cz));
      // Leave room for the question: on wide screens the screen sits left of centre, on phones above it.
      player.lean.x = cx;
      player.lean.y = cy;
      player.lean.z = cz;
      player.lean.yaw = yaw - (wide ? 0.32 : 0);
      player.lean.pitch = pitch - (wide ? 0 : 0.28);
      player.lean.k = s.k;
      return;
    }

    player.lean.k = 0;
    const g = group.current;
    if (!g) return;
    g.visible = s.k > 0.002;
    if (!g.visible) return;
    // Where it rests: the same pose BeatProp draws it in.
    const flat = kind === "paper" || kind === "badge";
    const face = spot.face ?? Math.atan2(at.x - spot.x, at.z - spot.z);
    _m.compose(
      _p.set(spot.x, spot.py, spot.z),
      _q.setFromEuler(_e.set(0, face, 0)),
      _s.set(1, 1, 1),
    );
    _p.set(0, flat ? 0.01 : ph / 2 + 0.02, 0).applyMatrix4(_m);
    _q.multiply(_q2.setFromEuler(_e.set(flat ? -Math.PI / 2 + 0.35 : -0.12, 0, 0)));
    // Where it ends up: in front of the camera, off to the side the panel isn't on.
    const fov = ((camera as THREE.PerspectiveCamera).fov * Math.PI) / 180;
    const d = HOLD_DIST[kind];
    const hh = Math.tan(fov / 2) * d;
    const hw = hh * (size.width / size.height);
    const sway = Math.sin(s.t * 1.3) * 0.004;
    _p2
      .set(wide ? -hw * 0.48 : 0, (wide ? -hh * 0.04 : hh * 0.42) + sway, -d)
      .applyMatrix4(camera.matrixWorld);
    _q2
      .copy(camera.quaternion)
      .multiply(
        new THREE.Quaternion().setFromEuler(_e.set(-0.06 + sway, wide ? 0.14 : 0, wide ? 0.03 : 0)),
      );
    const e = s.k * s.k * (3 - 2 * s.k);
    g.position.lerpVectors(_p, _p2, e);
    g.quaternion.slerpQuaternions(_q, _q2, e);
    // A little arc on the way up, like a hand bringing it in.
    g.position.y += Math.sin(e * Math.PI) * 0.12;
    // Turn it over once it's in hand if the beat reveals the other side.
    const wantTurn = open && flipped && s.k > 0.9 ? 1 : 0;
    s.turn += (wantTurn - s.turn) * Math.min(1, dt * 6);
    if (card.current) card.current.rotation.y = s.turn * Math.PI;
  });

  if (!spot || !prop || !hold) return null;
  const thick =
    kind === "phone" ? 0.009 : kind === "paper" ? 0.0015 : kind === "drive" ? 0.012 : 0.004;
  const body = kind === "paper" ? "#ece7db" : kind === "badge" ? "#f4f1ea" : "#111318";
  return (
    <group ref={group} visible={false} renderOrder={10}>
      <group ref={card}>
        <mesh>
          <boxGeometry args={[pw + 0.012, ph + 0.012, thick]} />
          <meshStandardMaterial
            color={body}
            roughness={kind === "paper" ? 0.9 : 0.35}
            metalness={kind === "phone" || kind === "drive" ? 0.4 : 0}
          />
        </mesh>
        <mesh position={[0, 0, thick / 2 + 0.0004]}>
          <planeGeometry args={[pw, ph]} />
          <meshBasicMaterial
            map={front ?? undefined}
            color={front ? "#ffffff" : "#1a2230"}
            toneMapped={false}
          />
        </mesh>
        <mesh position={[0, 0, -thick / 2 - 0.0004]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[pw, ph]} />
          <meshBasicMaterial
            map={back ?? front ?? undefined}
            color={back || front ? "#ffffff" : "#1a2230"}
            toneMapped={false}
          />
        </mesh>
        {kind === "phone" && (
          <mesh position={[pw * 0.3, ph * 0.42, -thick / 2 - 0.002]}>
            <boxGeometry args={[0.045, 0.045, 0.004]} />
            <meshStandardMaterial color="#22252b" roughness={0.3} metalness={0.5} />
          </mesh>
        )}
        {kind === "badge" && (
          <>
            <mesh position={[0, ph / 2 - 0.018, thick / 2 + 0.0008]}>
              <boxGeometry args={[0.05, 0.008, 0.001]} />
              <meshStandardMaterial color="#9aa0a6" />
            </mesh>
            <mesh position={[0, ph / 2 + 0.03, 0]}>
              <boxGeometry args={[0.03, 0.05, 0.004]} />
              <meshStandardMaterial color="#9aa0a6" metalness={0.8} roughness={0.25} />
            </mesh>
          </>
        )}
        {kind === "drive" && (
          <mesh position={[pw / 2 + 0.012, 0, 0]}>
            <boxGeometry args={[0.024, ph * 0.6, thick * 0.5]} />
            <meshStandardMaterial color="#c9ccd0" metalness={0.9} roughness={0.2} />
          </mesh>
        )}
      </group>
      {kind === "badge" && (
        // the lanyard, running up out of frame
        <group position={[0, ph / 2 + 0.05, 0]}>
          <mesh position={[-0.03, 0.22, -0.02]} rotation={[0.08, 0, -0.12]}>
            <boxGeometry args={[0.018, 0.44, 0.002]} />
            <meshStandardMaterial color="#1f3f8a" roughness={0.9} />
          </mesh>
          <mesh position={[0.03, 0.22, -0.02]} rotation={[0.08, 0, 0.12]}>
            <boxGeometry args={[0.018, 0.44, 0.002]} />
            <meshStandardMaterial color="#1f3f8a" roughness={0.9} />
          </mesh>
        </group>
      )}
    </group>
  );
}

/** Where the gold beam is on screen this frame, for the HUD's edge pointer (written by BeaconProbe). */
export const beacon = { on: false, sx: 0.5, sy: 0.5, behind: false, dist: 0 };
const _bp = new THREE.Vector3();

/** Projects the current beat's spot to the screen each frame, after the camera has moved. */
export function BeaconProbe({ spot }: { spot: { x: number; y: number; z: number } | null }) {
  useFrame(({ camera }) => {
    if (!spot) {
      beacon.on = false;
      return;
    }
    _bp.set(spot.x, spot.y + 1.3, spot.z).project(camera);
    beacon.on = true;
    beacon.behind = _bp.z > 1;
    beacon.sx = _bp.x * 0.5 + 0.5;
    beacon.sy = -_bp.y * 0.5 + 0.5;
    beacon.dist = Math.hypot(player.x - spot.x, player.z - spot.z);
  });
  return null;
}
