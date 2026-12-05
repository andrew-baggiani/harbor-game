import { Suspense, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Text } from "@react-three/drei";
import * as THREE from "three";
import barlowCondensed600 from "@fontsource/barlow-condensed/files/barlow-condensed-latin-600-normal.woff?url";
import barlowCondensed500 from "@fontsource/barlow-condensed/files/barlow-condensed-latin-500-normal.woff?url";
import {
  clearedSince,
  slotBusy,
  takeCard,
  type Card,
  type CardAnchor,
  type Slot,
} from "@/game/cards";

/**
 * World-space typography: beat titles, consequence callouts, shift open/close titles and name tags. They live in the
 * scene (perspective, parallax as the camera moves) but are drawn on top so they never hide behind a lamp.
 *
 * Performance rules this file keeps (see perf.tsx):
 * - No lights. Nothing here is lit, so light counts and lit shaders are untouched.
 * - One fixed pool of text meshes, built once and warmed on the first frames (rendered at zero opacity, then hidden), so
 *   the SDF shader is compiled and every glyph is in the atlas before the first card. A card only changes text,
 *   uniforms (opacity, clip) and transforms: no new materials, no shader compiles.
 * - prefers-reduced-motion: no kinetic entrance, just a fade.
 */

const FONT_TITLE = barlowCondensed600;
const FONT_SMALL = barlowCondensed500;
/** Every glyph a card can use, generated into the atlas up front. */
const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 ·:-–—'’.,!?&/%()#@+";

// The effect chain tone-maps after these are drawn (ACES), which pulls light colours down and greys them, so the type
// is authored a little over 1.0 to land on the HUD's ivory and gold.
const GOLD = new THREE.Color("#c4a574").multiplyScalar(1.45);
const CORAL = new THREE.Color("#ff8a73").multiplyScalar(1.35);
const IVORY = new THREE.Color("#f4f0e6").multiplyScalar(1.5);
const MUTED = new THREE.Color("#d9d4c8").multiplyScalar(1.15);

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
const span = (t: number, a: number, b: number) => ease((t - a) / (b - a));
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function dampAngle(from: number, to: number, rate: number, dt: number) {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + d * (1 - Math.exp(-rate * dt));
}

/** Materials shared by every text mesh: unlit, no fog, never tone-mapped twice, drawn last. */
function useTypeMaterials() {
  return useMemo(() => {
    const overlay = new THREE.MeshBasicMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    // Name tags are occlusion-aware: a wall in front hides them.
    const occluded = new THREE.MeshBasicMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const rule = new THREE.MeshBasicMaterial({
      color: GOLD,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      opacity: 0,
    });
    return { overlay, occluded, rule };
  }, []);
}

type TroikaText = THREE.Mesh & {
  text: string;
  fillOpacity: number;
  outlineOpacity: number;
  clipRect: [number, number, number, number] | null;
  color: THREE.Color | string | number;
  fontSize: number;
  textRenderInfo: { blockBounds: [number, number, number, number] } | null;
  sync: (cb?: () => void) => void;
};

const RULE_GEO = new THREE.PlaneGeometry(1, 1);

/** A soft dark pool behind a card, so the type reads over a bright wall or ceiling light. Black, alpha falls off. */
function backingTexture() {
  const w = 256;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = Math.abs(x / (w - 1) - 0.5) * 2;
        const dy = Math.abs(y / (h - 1) - 0.5) * 2;
        // Super-ellipse falloff: a soft rounded slab, not a vignette spot.
        const d = Math.pow(Math.pow(dx, 4) + Math.pow(dy, 4), 0.25);
        const v = 1 - Math.min(1, Math.max(0, (d - 0.35) / 0.65));
        const i = (y * w + x) * 4;
        img.data[i + 3] = Math.round(255 * v * v * (3 - 2 * v));
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Set a mesh's text and call back once it is laid out (straight away when it already says that). */
function setText(mesh: TroikaText, text: string, done: () => void) {
  if (mesh.text === text && mesh.textRenderInfo) {
    done();
    return;
  }
  mesh.text = text;
  mesh.sync(done);
}

type Warm = { frames: number; meshes: TroikaText[] };

/** Register text meshes for the warm-up (all must be laid out before the warm-up frames count down). */
function useWarm(warm: React.MutableRefObject<Warm>, refs: React.RefObject<TroikaText | null>[]) {
  useEffect(() => {
    const list = refs.map((r) => r.current).filter((m): m is TroikaText => !!m);
    warm.current.meshes.push(...list);
    return () => {
      warm.current.meshes = warm.current.meshes.filter((m) => !list.includes(m));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warm]);
}

type Live = {
  card: Card;
  t: number;
  /** Seconds into the exit, or -1 while showing. */
  out: number;
  pos: THREE.Vector3;
  yaw: number;
  /** Cards placed on the screen face the camera as it was when they appeared; world cards turn lazily (yaw). */
  facing: THREE.Quaternion | null;
  scale: number;
  widths: { kicker: number; title: number; sub: number };
  titleH: number;
  /** Sideways nudge (screen units) that keeps a world card inside the frame on narrow screens. */
  shift: number;
};

/** What each slot is showing, for automated checks (window.__drcType.slots()). */
const debugSlots: Record<Slot, unknown> = { main: null, callout: null };

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

function anchorPoint(at: CardAnchor, camera: THREE.Camera, out: THREE.Vector3) {
  if ("x" in at) return out.set(at.x, at.y, at.z);
  // A point `depth` metres along the ray through the given screen position.
  tmp.set(at.screenX, at.screenY, 0.5).unproject(camera).sub(camera.position).normalize();
  return out.copy(camera.position).addScaledVector(tmp, at.depth);
}

/** Proportions of a card, in units of the title cap height. */
const L = {
  kicker: 0.32,
  sub: 0.3,
  gapAbove: 0.34,
  gapBelow: 0.3,
  rule: 0.035,
};

function CardSlot({ slot, warm }: { slot: Slot; warm: React.MutableRefObject<Warm> }) {
  const camera = useThree((s) => s.camera);
  const mats = useTypeMaterials();
  const group = useRef<THREE.Group>(null);
  const kicker = useRef<TroikaText>(null);
  const title = useRef<TroikaText>(null);
  const sub = useRef<TroikaText>(null);
  const rule = useRef<THREE.Mesh>(null);
  const back = useRef<THREE.Mesh>(null);
  const live = useRef<Live | null>(null);
  const pending = useRef<{ card: Card; left: number } | null>(null);
  const started = useRef(performance.now());
  const reduce = useRef(reducedMotion());
  const accent = slot === "callout" ? CORAL : GOLD;
  useWarm(warm, [kicker, title, sub]);
  const ruleMat = useMemo(() => {
    const m = mats.rule.clone();
    m.color.copy(accent);
    return m;
  }, [mats.rule, accent]);
  const backMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#000000",
        map: backingTexture(),
        transparent: true,
        depthTest: false,
        depthWrite: false,
        fog: false,
        toneMapped: false,
        opacity: 0,
      }),
    [],
  );

  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => (reduce.current = q.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const g = group.current;
    const k = kicker.current;
    const ti = title.current;
    const su = sub.current;
    const ru = rule.current;
    const bk = back.current;
    if (!g || !k || !ti || !su || !ru || !bk) return;

    // Warm-up: the first frames draw every mesh once at zero opacity in front of the camera, so the shader and the
    // glyph atlas are ready before the first real card. Then the slot hides until it has something to show.
    if (warm.current.frames > 0) {
      camera.getWorldDirection(tmp);
      g.position.copy(camera.position).addScaledVector(tmp, 4);
      g.quaternion.copy(camera.quaternion);
      g.scale.setScalar(1);
      g.visible = true;
      for (const t of [k, ti, su]) {
        t.fillOpacity = 0;
        t.outlineOpacity = 0;
      }
      ruleMat.opacity = 0;
      backMat.opacity = 0;
      return;
    }

    if (clearedSince(started.current)) {
      started.current = performance.now();
      live.current = null;
      pending.current = null;
    }

    // Start the next card once its text has been laid out.
    if (!live.current && !pending.current) {
      const card = takeCard(slot);
      if (card) {
        pending.current = { card, left: 3 };
        const done = () => {
          if (pending.current) pending.current.left -= 1;
        };
        setText(k, card.kicker, done);
        setText(ti, card.title, done);
        setText(su, card.sub ?? "", done);
      }
    }
    if (pending.current && pending.current.left <= 0) {
      const card = pending.current.card;
      pending.current = null;
      const pos = anchorPoint(card.at, camera, new THREE.Vector3());
      const dist = pos.distanceTo(camera.position);
      const scale = card.size ?? Math.min(1.1, Math.max(0.2, dist * 0.034));
      const w = (t: TroikaText) => {
        const b = t.textRenderInfo?.blockBounds;
        return b ? b[2] - b[0] : 0;
      };
      const yaw = Math.atan2(camera.position.x - pos.x, camera.position.z - pos.z);
      live.current = {
        card,
        t: 0,
        out: -1,
        pos,
        yaw,
        facing: "x" in card.at ? null : camera.quaternion.clone(),
        scale,
        widths: { kicker: w(k), title: w(ti), sub: w(su) },
        shift: 0,
        titleH: ti.textRenderInfo
          ? ti.textRenderInfo.blockBounds[3] - ti.textRenderInfo.blockBounds[1]
          : 1,
      };
    }

    const c = live.current;
    slotBusy[slot] = !!c || !!pending.current;
    debugSlots[slot] = c
      ? {
          title: c.card.title,
          t: +c.t.toFixed(2),
          out: +c.out.toFixed(2),
          pos: c.pos.toArray().map((v) => +v.toFixed(2)),
          scale: +c.scale.toFixed(2),
        }
      : pending.current
        ? "pending"
        : null;
    if (!c) {
      g.visible = false;
      return;
    }

    c.t += dt;
    const fast = reduce.current;
    const inDur = fast ? 0.45 : 1.25;
    const hold = c.card.hold ?? 4.2;
    if (c.out < 0 && (c.card.until?.() || c.t > inDur + hold)) c.out = 0;
    if (c.out >= 0) c.out += dt * (c.card.until?.() ? 2.2 : 1);
    const outDur = 0.7;
    if (c.out >= outDur) {
      live.current = null;
      g.visible = false;
      return;
    }

    // Placement: stand at the anchor and turn lazily toward the camera, never more than ~30 degrees off, so the type
    // keeps its perspective as you walk past it but stays readable.
    g.visible = true;
    const want = Math.atan2(camera.position.x - c.pos.x, camera.position.z - c.pos.z);
    c.yaw = dampAngle(c.yaw, want, 1.1, dt);
    let off = want - c.yaw;
    while (off > Math.PI) off -= Math.PI * 2;
    while (off < -Math.PI) off += Math.PI * 2;
    if (Math.abs(off) > 0.52) c.yaw = want - Math.sign(off) * 0.52;

    const t = c.t;
    const leave = c.out >= 0 ? ease(c.out / outDur) : 0;
    const a = fast ? smooth(0, inDur, t) * (1 - leave) : 1 - leave;
    // Settle: the whole card drifts back from slightly in front of its anchor, and rises a touch on the way out.
    const settle = fast ? 0 : 1 - span(t, 0, 1.1);
    // Keep the card inside the frame (portrait phones especially): shrink it if it's wider than the screen, and slide
    // it sideways along the camera's right if it would hang off an edge.
    const ruleW = Math.max(c.widths.title, c.widths.kicker, c.widths.sub) * 1.08 + 0.2;
    const cam = camera as THREE.PerspectiveCamera;
    const dist = Math.max(0.5, c.pos.distanceTo(cam.position));
    const halfView =
      dist * Math.tan(THREE.MathUtils.degToRad(cam.fov || 50) / 2) * (cam.aspect || 1);
    let scale = c.scale;
    let hw = ((ruleW / 2) * scale) / halfView;
    if (hw > 0.9) {
      scale *= 0.9 / hw;
      hw = 0.9;
    }
    tmp.copy(c.pos).project(cam);
    let nudge = 0;
    if (tmp.z < 1) {
      if (tmp.x + hw > 0.94) nudge = 0.94 - hw - tmp.x;
      else if (tmp.x - hw < -0.94) nudge = -0.94 + hw - tmp.x;
    }
    c.shift += (nudge - c.shift) * (c.t < 0.1 ? 1 : 1 - Math.exp(-6 * dt));
    g.position.copy(c.pos);
    tmp.set(1, 0, 0).applyQuaternion(cam.quaternion);
    g.position.addScaledVector(tmp, c.shift * halfView);
    camera.getWorldDirection(tmp2);
    g.position.addScaledVector(tmp2, -settle * 0.5 * scale);
    g.position.y += leave * 0.18 * scale;
    if (c.facing) g.quaternion.copy(c.facing);
    else g.rotation.set(0, c.yaw, 0);
    g.scale.setScalar(scale);

    const H = 1; // title cap height in local units
    // Rule: sweeps out from the centre.
    const ruleP = fast ? 1 : span(t, 0, 0.55);
    ru.scale.set(Math.max(0.0001, ruleW * ruleP), L.rule, 1);
    ru.position.set(0, -0.06, -0.04);
    ruleMat.opacity = 0.9 * a;

    // Backing: a soft dark pool behind the whole card, there as long as the card is.
    const tall = H + L.gapAbove + L.kicker * 1.4 + L.gapBelow + L.sub * 1.4;
    bk.scale.set(ruleW * 1.35 + 0.6, tall * 1.7, 1);
    bk.position.set(0, (H + L.gapAbove + L.kicker * 1.4 - L.gapBelow - L.sub * 1.4) / 2, -0.12);
    backMat.opacity = 0.62 * a * (fast ? 1 : span(t, 0, 0.5));

    // Title: rises out of the rule (a mask at the rule line), from a hair deeper in z for parallax.
    const rise = fast ? 0 : 1 - span(t, 0.22, 1.05);
    ti.position.set(0, -rise * c.titleH, 0);
    ti.clipRect = [-1e3, rise * c.titleH, 1e3, 1e3];
    ti.fillOpacity = a * (fast ? 1 : span(t, 0.2, 0.55));
    ti.outlineOpacity = 0.7 * ti.fillOpacity;

    // Kicker: wipes open from the centre, standing a little proud of the title.
    const wipe = fast ? 1 : span(t, 0.12, 0.8);
    const kw = (c.widths.kicker / 2 + 0.05) * wipe;
    k.position.set(0, H + L.gapAbove, 0.08);
    k.clipRect = [-kw, -1e3, kw, 1e3];
    k.fillOpacity = a;
    k.outlineOpacity = 0.75 * a;

    // Sub: fades in under the rule.
    su.position.set(0, -L.gapBelow, 0.04);
    su.fillOpacity = a * (fast ? 1 : span(t, 0.7, 1.25)) * 0.92;
    su.outlineOpacity = 0.75 * su.fillOpacity;
  }, 2);

  const kickerColor = accent;
  return (
    <group ref={group} visible={false}>
      <mesh ref={back} geometry={RULE_GEO} material={backMat} renderOrder={996} />
      <mesh ref={rule} geometry={RULE_GEO} material={ruleMat} renderOrder={998} />
      <Text
        ref={kicker as never}
        font={FONT_SMALL}
        characters={GLYPHS}
        fontSize={L.kicker / 0.7}
        letterSpacing={0.28}
        anchorX="center"
        anchorY="bottom"
        color={kickerColor}
        outlineWidth={0}
        outlineBlur="45%"
        outlineColor="#000000"
        outlineOpacity={0}
        material={mats.overlay}
        renderOrder={999}
      >
        {"08:41 · WARM"}
      </Text>
      <Text
        ref={title as never}
        font={FONT_TITLE}
        characters={GLYPHS}
        fontSize={1 / 0.7}
        letterSpacing={0.06}
        anchorX="center"
        anchorY="bottom"
        color={IVORY}
        outlineWidth={0}
        outlineBlur="28%"
        outlineColor="#000000"
        outlineOpacity={0}
        material={mats.overlay}
        renderOrder={999}
      >
        {"THE WARM UP"}
      </Text>
      <Text
        ref={sub as never}
        font={FONT_SMALL}
        characters={GLYPHS}
        fontSize={L.sub / 0.7}
        letterSpacing={0.2}
        anchorX="center"
        anchorY="top"
        color={MUTED}
        outlineWidth={0}
        outlineBlur="45%"
        outlineColor="#000000"
        outlineOpacity={0}
        material={mats.overlay}
        renderOrder={999}
      >
        {"WARM"}
      </Text>
    </group>
  );
}

export type Tag = {
  id: string;
  name: string;
  role: string;
  /** World position of the top of the head; null hides the tag. */
  at: () => { x: number; y: number; z: number } | null;
};

/** Small billboarded name tags over key people: distance-faded, hidden behind walls, hidden face to face. */
function NameTag({
  tag,
  warm,
  hide,
}: {
  tag: Tag;
  warm: React.MutableRefObject<Warm>;
  hide: () => boolean;
}) {
  const camera = useThree((s) => s.camera);
  const mats = useTypeMaterials();
  const group = useRef<THREE.Group>(null);
  const name = useRef<TroikaText>(null);
  const role = useRef<TroikaText>(null);
  const alpha = useRef(0);
  useWarm(warm, [name, role]);
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const g = group.current;
    if (!g || !name.current || !role.current) return;
    if (warm.current.frames > 0) {
      camera.getWorldDirection(tmp);
      g.position.copy(camera.position).addScaledVector(tmp, 4);
      g.quaternion.copy(camera.quaternion);
      g.visible = true;
      for (const t of [name.current, role.current]) {
        t.fillOpacity = 0;
        t.outlineOpacity = 0;
      }
      return;
    }
    const at = hide() ? null : tag.at();
    let want = 0;
    if (at) {
      const d = Math.hypot(
        camera.position.x - at.x,
        camera.position.y - at.y,
        camera.position.z - at.z,
      );
      // Readable from across a room, gone once you are face to face (the conversation names them) or far away.
      want = smooth(3.2, 5.2, d) * (1 - smooth(15, 21, d));
      // Sits clear of the head (the tag is occluded like anything else, so it mustn't dip into the figure).
      g.position.set(at.x, at.y + 0.42, at.z);
      const s = Math.min(1.6, Math.max(0.7, d / 8));
      g.scale.setScalar(s);
      g.quaternion.copy(camera.quaternion);
    }
    alpha.current += (want - alpha.current) * (1 - Math.exp(-6 * dt));
    if (alpha.current < 0.01) {
      g.visible = false;
      return;
    }
    g.visible = true;
    name.current.fillOpacity = alpha.current;
    role.current.fillOpacity = alpha.current * 0.85;
    name.current.outlineOpacity = alpha.current * 0.6;
    role.current.outlineOpacity = alpha.current * 0.6;
  }, 2);
  return (
    <group ref={group} visible={false}>
      <Text
        ref={name as never}
        font={FONT_TITLE}
        characters={GLYPHS}
        fontSize={0.2}
        letterSpacing={0.14}
        anchorX="center"
        anchorY="bottom"
        color={IVORY}
        outlineWidth={0}
        outlineBlur="40%"
        outlineColor="#000000"
        outlineOpacity={0}
        material={mats.occluded}
        renderOrder={997}
      >
        {tag.name.toUpperCase()}
      </Text>
      <Text
        ref={role as never}
        font={FONT_SMALL}
        characters={GLYPHS}
        fontSize={0.12}
        letterSpacing={0.24}
        anchorX="center"
        anchorY="top"
        position={[0, -0.03, 0]}
        color={GOLD}
        outlineWidth={0}
        outlineBlur="45%"
        outlineColor="#000000"
        outlineOpacity={0}
        material={mats.occluded}
        renderOrder={997}
      >
        {tag.role.toUpperCase()}
      </Text>
    </group>
  );
}

/** Counts warm-up frames down once everything has loaded, then hides the warm-up draws. */
function WarmClock({ warm }: { warm: React.MutableRefObject<Warm> }) {
  useFrame(() => {
    const w = warm.current;
    if (w.frames > 0 && w.meshes.length > 0 && w.meshes.every((m) => !!m.textRenderInfo))
      w.frames -= 1;
  }, 3);
  return null;
}

/**
 * Mount once inside a <Canvas>. `tags` are the name tags for this scene; `hideTags` hides all of them (a conversation
 * or an app is open). Cards come from cards.ts.
 */
export function WorldType({
  tags = [],
  hideTags = () => false,
}: {
  tags?: Tag[];
  hideTags?: () => boolean;
}) {
  const warm = useRef<Warm>({ frames: 4, meshes: [] });
  useEffect(() => {
    (window as unknown as { __drcType?: unknown }).__drcType = {
      warmed: () => warm.current.frames <= 0,
      slots: () => ({ ...debugSlots }),
    };
  }, []);
  return (
    <Suspense fallback={null}>
      <CardSlot slot="main" warm={warm} />
      <CardSlot slot="callout" warm={warm} />
      {tags.map((t) => (
        <NameTag key={t.id} tag={t} warm={warm} hide={hideTags} />
      ))}
      <WarmClock warm={warm} />
    </Suspense>
  );
}
