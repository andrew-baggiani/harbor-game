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
  kick,
  type Card,
  type CardAnchor,
  type CardTone,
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
 * - Every useFrame here runs at priority 0 or below. A positive priority tells R3F that someone else renders the frame;
 *   with the effect chain off (low quality, which slow phones drop to) nobody does, and the canvas stays black.
 */

const FONT_TITLE = barlowCondensed600;
const FONT_SMALL = barlowCondensed500;
/** Every glyph a card can use, generated into the atlas up front. */
const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 ·:-–—'’.,!?&/%()#@+";

// The effect chain tone-maps after these are drawn (ACES), which pulls light colours down and greys them, so the type
// is authored a little over 1.0 to land on the HUD's ivory and gold.
const GOLD = new THREE.Color("#c4a574").multiplyScalar(1.45);
// Coral and teal sit on a near-opaque plate (callouts land on floor 14's bright walls), so they can be pushed hard.
const CORAL = new THREE.Color("#ff9a84").multiplyScalar(1.6);
const TEAL = new THREE.Color("#8fe8bd").multiplyScalar(1.45);
const IVORY = new THREE.Color("#f4f0e6").multiplyScalar(1.5);
const MUTED = new THREE.Color("#d9d4c8").multiplyScalar(1.15);
/** The name tag's role line: lighter than the card gold, so it holds up against white walls. */
const TAG_GOLD = new THREE.Color("#ecd09a").multiplyScalar(1.5);

const TONES: Record<CardTone, { accent: THREE.Color; plate: THREE.Color; plateA: number }> = {
  gold: { accent: GOLD, plate: new THREE.Color("#000000"), plateA: 0.6 },
  // Reactions read as a solid slab: deep and slightly tinted, opaque enough to beat a lit wall behind them.
  coral: { accent: CORAL, plate: new THREE.Color("#140504"), plateA: 0.9 },
  teal: { accent: TEAL, plate: new THREE.Color("#03100b"), plateA: 0.88 },
};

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
        // Super-ellipse falloff: a soft-edged slab, solid through the middle (where the words are), not a vignette
        // spot. Bloom from a bright wall behind bleeds into a soft spot and greys it; a solid middle holds.
        const d = Math.pow(Math.pow(dx, 5) + Math.pow(dy, 5), 0.2);
        const v = 1 - Math.min(1, Math.max(0, (d - 0.58) / 0.42));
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
  /** Downward nudge (screen units) that keeps a card clear of the HUD in the top-left corner. */
  lift: number;
  tone: CardTone;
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

/** How close a world card may come to the camera (metres). */
const MIN_DIST = 3.4;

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
  const defaultTone: CardTone = slot === "callout" ? "coral" : "gold";
  const accent = TONES[defaultTone].accent;
  useWarm(warm, [kicker, title, sub]);
  const ruleMat = useMemo(() => {
    const m = mats.rule.clone();
    m.color.copy(accent);
    return m;
  }, [mats.rule, accent]);
  const backMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        name: "drc-cardplate",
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
      // Colours are uniforms: switching a slot's accent per card compiles nothing.
      const tone = card.tone ?? defaultTone;
      const look = TONES[tone];
      ruleMat.color.copy(look.accent);
      backMat.color.copy(look.plate);
      k.color = look.accent;
      card.onShow?.();
      live.current = {
        tone,
        card,
        t: 0,
        out: -1,
        pos,
        yaw,
        facing: "x" in card.at ? null : camera.quaternion.clone(),
        scale,
        widths: { kicker: w(k), title: w(ti), sub: w(su) },
        shift: 0,
        lift: 0,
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
          tone: c.tone,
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
    const stamp = !!c.card.stamp && !fast;
    const inDur = fast ? 0.45 : stamp ? 0.5 : 1.25;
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
    const a = fast ? smooth(0, inDur, t) * (1 - leave) : stamp ? smooth(0, 0.1, t) * (1 - leave) : 1 - leave;
    // Settle: the whole card drifts back from slightly in front of its anchor, and rises a touch on the way out.
    // A stamp has no drift: it slams down from a little larger and lands with a small overshoot.
    const settle = fast || stamp ? 0 : 1 - span(t, 0, 1.1);
    const punch = stamp ? 1 + 0.42 * Math.pow(1 - Math.min(1, t / 0.17), 2) - 0.035 * Math.sin(Math.min(1, Math.max(0, (t - 0.17) / 0.22)) * Math.PI) : 1;
    // Keep the card inside the frame (portrait phones especially): shrink it if it's wider than the screen, and slide
    // it sideways along the camera's right if it would hang off an edge.
    const ruleW = Math.max(c.widths.title, c.widths.kicker, c.widths.sub) * 1.08 + 0.2;
    const cam = camera as THREE.PerspectiveCamera;
    const dist = Math.max(c.facing ? 0.5 : MIN_DIST, c.pos.distanceTo(cam.position));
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
      // A card turned up to 30 degrees off the camera has its near end in perspective, wider than it measures flat:
      // leave room for that, or its first letters hang off the edge (HARBOR TOWER on a phone).
      const edge = hw * (c.facing ? 1 : 1.18);
      if (tmp.x + edge > 0.94) nudge = 0.94 - edge - tmp.x;
      else if (tmp.x - edge < -0.94) nudge = -0.94 + edge - tmp.x;
    }
    c.shift += (nudge - c.shift) * (c.t < 0.1 ? 1 : 1 - Math.exp(-6 * dt));
    // And keep it off the HUD: the objective and steps across the top, and the talk panel under them on the left. A
    // title anchored high (the tower's name over its door) used to print straight through them.
    const halfViewV = dist * Math.tan(THREE.MathUtils.degToRad(cam.fov || 50) / 2);
    let drop = 0;
    if (tmp.z < 1 && !c.facing) {
      const top = tmp.y + ((1 + L.gapAbove + L.kicker * 1.4) * scale) / halfViewV;
      const left = tmp.x + c.shift - hw;
      const roof = left < -0.36 ? 0.34 : 0.6;
      if (top > roof) drop = top - roof;
    }
    c.lift += (drop - c.lift) * (c.t < 0.1 ? 1 : 1 - Math.exp(-6 * dt));
    g.position.copy(c.pos);
    // Never closer than a few metres: walk right up to a title (or make a call standing at a desk) and it keeps its
    // distance along the line of sight instead of filling the screen at a slant.
    tmp2.copy(g.position).sub(cam.position);
    const away = tmp2.length();
    if (!c.facing && away < MIN_DIST && away > 1e-3) {
      g.position.copy(cam.position).addScaledVector(tmp2, MIN_DIST / away);
      c.yaw = dampAngle(c.yaw, want, 6, dt); // this close, square up to the camera
    }
    tmp.set(1, 0, 0).applyQuaternion(cam.quaternion);
    g.position.addScaledVector(tmp, c.shift * halfView);
    tmp.set(0, 1, 0).applyQuaternion(cam.quaternion);
    g.position.addScaledVector(tmp, -c.lift * halfViewV);
    camera.getWorldDirection(tmp2);
    g.position.addScaledVector(tmp2, -settle * 0.5 * scale);
    g.position.y += leave * 0.18 * scale;
    if (c.facing) g.quaternion.copy(c.facing);
    else g.rotation.set(0, c.yaw, 0);
    g.scale.setScalar(scale * punch);

    const H = 1; // title cap height in local units
    // Rule: sweeps out from the centre.
    const ruleP = fast ? 1 : stamp ? span(t, 0.08, 0.36) : span(t, 0, 0.55);
    ru.scale.set(Math.max(0.0001, ruleW * ruleP), L.rule, 1);
    ru.position.set(0, -0.06, -0.04);
    ruleMat.opacity = 0.9 * a;

    // Backing: a soft dark pool behind the whole card, there as long as the card is.
    const tall = H + L.gapAbove + L.kicker * 1.4 + L.gapBelow + L.sub * 1.4;
    bk.scale.set(ruleW * 1.35 + 0.6, tall * 1.7, 1);
    bk.position.set(0, (H + L.gapAbove + L.kicker * 1.4 - L.gapBelow - L.sub * 1.4) / 2, -0.12);
    backMat.opacity = TONES[c.tone].plateA * a * (fast || stamp ? 1 : span(t, 0, 0.5));

    // Title: rises out of the rule (a mask at the rule line), from a hair deeper in z for parallax.
    const rise = fast || stamp ? 0 : 1 - span(t, 0.22, 1.05);
    ti.position.set(0, -rise * c.titleH, 0);
    ti.clipRect = [-1e3, rise * c.titleH, 1e3, 1e3];
    ti.fillOpacity = a * (fast || stamp ? 1 : span(t, 0.2, 0.55));
    ti.outlineOpacity = 0.8 * ti.fillOpacity;

    // Kicker: wipes open from the centre, standing a little proud of the title.
    const wipe = fast ? 1 : stamp ? span(t, 0.12, 0.42) : span(t, 0.12, 0.8);
    const kw = (c.widths.kicker / 2 + 0.05) * wipe;
    k.position.set(0, H + L.gapAbove, 0.08);
    k.clipRect = [-kw, -1e3, kw, 1e3];
    k.fillOpacity = a;
    k.outlineOpacity = 0.85 * a;

    // Sub: fades in under the rule.
    su.position.set(0, -L.gapBelow, 0.04);
    su.fillOpacity = a * (fast ? 1 : stamp ? span(t, 0.25, 0.5) : span(t, 0.7, 1.25)) * 0.95;
    su.outlineOpacity = 0.85 * su.fillOpacity;
  }, 0);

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
        outlineWidth="5%"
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
        outlineWidth="2.5%"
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
        outlineWidth="5%"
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
  const pill = useRef<THREE.Mesh>(null);
  const alpha = useRef(0);
  useWarm(warm, [name, role]);
  // A soft dark plate behind the name and role: on floor 14's white walls the gold role line vanished without it.
  // Same program as the card backing (unlit, mapped, transparent), only depth-tested like the tag itself.
  const pillMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        name: "drc-tagplate",
        color: "#000000",
        map: backingTexture(),
        transparent: true,
        depthTest: true,
        depthWrite: false,
        fog: false,
        toneMapped: false,
        opacity: 0,
      }),
    [],
  );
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
      pillMat.opacity = 0;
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
    role.current.fillOpacity = alpha.current;
    name.current.outlineOpacity = alpha.current * 0.75;
    role.current.outlineOpacity = alpha.current * 0.85;
    // Fit the plate to the wider of the two lines.
    const p = pill.current;
    if (p) {
      const wOf = (t: TroikaText) => {
        const b = t.textRenderInfo?.blockBounds;
        return b ? b[2] - b[0] : 0.8;
      };
      const w = Math.max(wOf(name.current), wOf(role.current));
      p.scale.set(w * 1.5 + 0.5, 0.78, 1);
      p.position.set(0, 0.02, -0.02);
      pillMat.opacity = alpha.current * 0.6;
    }
  }, 0);
  return (
    <group ref={group} visible={false}>
      <mesh ref={pill} geometry={RULE_GEO} material={pillMat} renderOrder={996} />
      <Text
        ref={name as never}
        font={FONT_TITLE}
        characters={GLYPHS}
        fontSize={0.2}
        letterSpacing={0.14}
        anchorX="center"
        anchorY="bottom"
        color={IVORY}
        outlineWidth="3%"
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
        fontSize={0.14}
        letterSpacing={0.2}
        anchorX="center"
        anchorY="top"
        position={[0, -0.035, 0]}
        color={TAG_GOLD}
        outlineWidth="6%"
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

/**
 * The camera beat when you make a call: the lens narrows a couple of degrees and eases back over half a second. Applied
 * as an offset on top of whatever the rig set (taken off before the rig runs, put back after), so it never drifts.
 * Nothing under prefers-reduced-motion.
 */
function Kick() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const applied = useRef(0);
  useFrame(() => {
    if (applied.current) {
      camera.fov += applied.current;
      applied.current = 0;
      camera.updateProjectionMatrix();
    }
  }, -2);
  useFrame(() => {
    const t = (performance.now() - kick.at) / 1000;
    if (t < 0 || t > 0.7 || reducedMotion() || !camera.isPerspectiveCamera) return;
    // Quick in (80 ms), slow out.
    const e = t < 0.08 ? t / 0.08 : Math.pow(1 - (t - 0.08) / 0.62, 2);
    const off = 2.2 * kick.strength * e;
    camera.fov -= off;
    applied.current = off;
    camera.updateProjectionMatrix();
  }, 0);
  return null;
}

/** Counts warm-up frames down once everything has loaded, then hides the warm-up draws. */
function WarmClock({ warm }: { warm: React.MutableRefObject<Warm> }) {
  useFrame(() => {
    const w = warm.current;
    if (w.frames > 0 && w.meshes.length > 0 && w.meshes.every((m) => !!m.textRenderInfo))
      w.frames -= 1;
  }, 0);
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
      <Kick />
    </Suspense>
  );
}
