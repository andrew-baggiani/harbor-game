import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { GenChar } from "@/game/genchar";
import { Human } from "@/game/human";
import { OFFICE_Y, walker } from "@/game/layout";
import { useQuality } from "@/game/perf";
import { PLAYERS, readPlayer } from "@/game/players";

/**
 * Floor 14 isn't empty at night: a coworker heading down the north aisle and back, and the cleaner working round the
 * cart by the south windows. Both are the generated characters the game already ships (idle and walk clips), walking
 * fixed routes along aisles that no decision uses, pausing at each end, and stopping politely when you're in the way.
 *
 * Cost: two skinned bodies on floor 14 only (the group is hidden everywhere else), one on phones, none on the lowest
 * quality levels. No lights. Their shaders are the same as every other character's, warmed with the cast.
 */

type Stop = { x: number; z: number; wait?: number; face?: number };

/** Two people on the floor, unless the shift has cast the same body in a decision (see `ambient.skip`). */
export const CLEANER_URL = "/assets/models/cast/contractor.glb";

/** Bodies a shift's own cast is using right now: an ambient extra with the same face stays home. */
export const ambient = { skip: new Set<string>() };

/** A coworker that isn't you: the first of the playable four you didn't pick. */
function coworkerUrl() {
  const me = readPlayer()?.id;
  const order = ["jen", "danny", "marcus", "priya"];
  const pick = order.map((id) => PLAYERS.find((p) => p.id === id)!).find((p) => p.id !== me) ?? PLAYERS[0];
  return pick;
}

/** Character files floor 14's extras use, for the shader and texture warm-up. */
export function ambientUrls() {
  return [CLEANER_URL, coworkerUrl().url];
}

// The north aisle (z -10.3) is clear from the west wall to the kitchen; no Monday or week decision stands on it.
const AISLE: Stop[] = [
  { x: -7.6, z: -10.3, wait: 3.5, face: Math.PI },
  { x: 5.3, z: -10.3, wait: 4.5, face: 0 },
];
// The cleaner: by the cart, then down the cross aisle to the west pods and back.
const ROUND: Stop[] = [
  { x: 1.0, z: -3.05, wait: 9, face: Math.PI / 2 + 0.3 },
  { x: 1.0, z: -4.35 },
  { x: -2.7, z: -4.35, wait: 6, face: -Math.PI / 2 },
  { x: 1.0, z: -4.35 },
];

export function FloorLife() {
  const q = useQuality();
  const coarse = useMemo(
    () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches,
    [],
  );
  const coworker = useMemo(coworkerUrl, []);
  // The two lowest levels hide them (a busy floor isn't worth the frames there). Hidden, not unmounted: a quality step
  // back up mid-shift then shows bodies that are already loaded and compiled.
  return (
    <group visible={q.shadows}>
      <Extra url={CLEANER_URL} height={1.78} route={ROUND} speed={0.85} phase={0} />
      {!coarse && <Extra url={coworker.url} height={coworker.height} route={AISLE} speed={1.15} phase={0.45} />}
    </group>
  );
}

function dampAngle(from: number, to: number, rate: number, dt: number) {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + d * (1 - Math.exp(-rate * dt));
}

function Extra({ url, height, route, speed, phase }: { url: string; height: number; route: Stop[]; speed: number; phase: number }) {
  const ref = useRef<THREE.Group>(null);
  const shadowsOff = useRef(false);
  // Start part-way round, so the two of them aren't in step.
  const st = useRef({ i: 0, x: route[0].x, z: route[0].z, yaw: route[0].face ?? 0, wait: (route[0].wait ?? 0) * phase, v: 0 });
  useFrame((_, raw) => {
    const g = ref.current;
    if (!g) return;
    const dt = Math.min(raw, 0.05);
    const s = st.current;
    g.visible = !ambient.skip.has(url);
    // Indoors under a ceiling the moon's shadow never reaches them: don't pay to draw them into the shadow map.
    if (!shadowsOff.current && g.children.length) {
      let found = false;
      g.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = false;
          found = (o as THREE.SkinnedMesh).isSkinnedMesh || found;
        }
      });
      shadowsOff.current = found;
    }
    const here = route[s.i];
    let want = 0;
    if (s.wait > 0) {
      s.wait -= dt;
      if (here.face !== undefined) s.yaw = dampAngle(s.yaw, here.face, 3, dt);
      if (s.wait <= 0) s.i = (s.i + 1) % route.length;
    } else {
      const to = route[s.i];
      const dx = to.x - s.x;
      const dz = to.z - s.z;
      const d = Math.hypot(dx, dz);
      // Someone in the way (you): stop and wait for them to pass, the way people do in an office.
      const onFloor = Math.abs(walker.y - OFFICE_Y) < 1.5;
      const ahead = onFloor && d > 0.01 && (walker.x - s.x) * dx + (walker.z - s.z) * dz > 0;
      const gap = Math.hypot(walker.x - s.x, walker.z - s.z);
      const blocked = ahead && gap < 1.35;
      if (d < 0.05) {
        s.wait = to.wait ?? 0;
        if (!s.wait) s.i = (s.i + 1) % route.length;
      } else if (!blocked || gap > 0.85) {
        // Blocked: slow to a stop over the next few steps instead of freezing in place while the legs keep walking.
        want = blocked ? 0 : speed;
        const step = Math.min(d, s.v * dt);
        s.x += (dx / d) * step;
        s.z += (dz / d) * step;
        s.yaw = dampAngle(s.yaw, Math.atan2(dx, dz), 6, dt);
      }
    }
    // Ease in and out of a walk rather than snapping between standing and striding (quicker when he isn't moving at all,
    // so the legs don't stride on the spot).
    const stuck = s.wait <= 0 && want === 0 && Math.hypot(walker.x - s.x, walker.z - s.z) <= 0.85;
    s.v += (want - s.v) * (1 - Math.exp(-(stuck ? 14 : 5) * dt));
    g.position.set(s.x, OFFICE_Y, s.z);
    g.rotation.y = s.yaw;
  });
  return (
    <group ref={ref}>
      <GenChar
        url={url}
        height={height}
        speedOf={() => st.current.v}
        fallback={<Human gait="idle" tint="#3a4450" hair="#2a1d14" scale={height / 1.78} phase={1.1} />}
      />
    </group>
  );
}
