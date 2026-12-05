import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { OFFICE_Y } from "@/game/layout";
import { useQuality } from "@/game/perf";

/**
 * A little air in floor 14's light: a faint cone of haze under each ceiling fixture, with dust turning slowly in it.
 * Unlit, additive, no depth writes, no lights. Five draws for the cones and one for all the dust; the dust is off on
 * phones and on the lower quality levels, and holds still under prefers-reduced-motion. Each cone fades out as the
 * camera comes inside it (from in there it would only grey the whole view).
 */

// The fixtures in harbor_office_f14.glb (F14_*_Light), at the ceiling.
const LIGHTS: [number, number, number][] = [
  [-2.0, -7.5, 1.7],
  [7.8, -10.8, 1.25],
  [-5.5, -2.4, 1.45],
  [1.5, -15.2, 1.15],
  [3.4, -7.6, 1.45],
];
const TOP = OFFICE_Y + 2.68;
const H = 2.62;

let shaftTex: THREE.Texture | null = null;
/** Bright under the fixture, gone by the floor; a little brighter through the middle of the cone's sides. */
function shaftTexture() {
  if (shaftTex) return shaftTex;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const g = c.getContext("2d")!;
  const v = g.createLinearGradient(0, 0, 0, 128);
  v.addColorStop(0, "rgba(255,244,225,0.9)");
  v.addColorStop(0.25, "rgba(255,240,218,0.45)");
  v.addColorStop(0.7, "rgba(255,236,210,0.12)");
  v.addColorStop(1, "rgba(255,236,210,0)");
  g.fillStyle = v;
  g.fillRect(0, 0, 64, 128);
  shaftTex = new THREE.CanvasTexture(c);
  shaftTex.colorSpace = THREE.SRGBColorSpace;
  return shaftTex;
}

let moteTex: THREE.Texture | null = null;
function moteTexture() {
  if (moteTex) return moteTex;
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, "rgba(255,248,232,1)");
  r.addColorStop(0.35, "rgba(255,244,222,0.45)");
  r.addColorStop(1, "rgba(255,244,222,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
  moteTex = new THREE.CanvasTexture(c);
  moteTex.colorSpace = THREE.SRGBColorSpace;
  return moteTex;
}

const CONE = new THREE.CylinderGeometry(0.32, 1, 1, 28, 1, true);
const PER = 36;

export function Haze() {
  const q = useQuality();
  const coarse = useMemo(() => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches, []);
  const still = useMemo(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );
  const mats = useMemo(
    () =>
      LIGHTS.map(
        () =>
          new THREE.MeshBasicMaterial({
            map: shaftTexture(),
            color: new THREE.Color("#ffe9cc"),
            transparent: true,
            opacity: 0.075,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            toneMapped: false,
            fog: false,
            name: "drc-haze",
          }),
      ),
    [],
  );
  const dust = useMemo(() => {
    const pos = new Float32Array(LIGHTS.length * PER * 3);
    const seed = new Float32Array(LIGHTS.length * PER * 3);
    LIGHTS.forEach(([x, z, r], li) => {
      for (let i = 0; i < PER; i += 1) {
        const k = (li * PER + i) * 3;
        const h = Math.random();
        const a = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(Math.random()) * (0.3 + r * 0.75 * h);
        seed[k] = a;
        seed[k + 1] = 1 - h; // height from the top, 0..1
        seed[k + 2] = rr;
        pos[k] = x + Math.cos(a) * rr;
        pos[k + 1] = TOP - (1 - h) * H;
        pos[k + 2] = z + Math.sin(a) * rr;
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: moteTexture(),
      size: 0.022,
      sizeAttenuation: true,
      color: new THREE.Color("#fff1dc"),
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      fog: false,
    });
    mat.name = "drc-dust";
    return { geo, mat, seed };
  }, []);
  const motes = useRef<THREE.Points>(null);

  useFrame(({ camera, clock }) => {
    LIGHTS.forEach(([x, z, r], i) => {
      // Fade the cone as the camera walks into it.
      const d = Math.hypot(camera.position.x - x, camera.position.z - z);
      const inside = THREE.MathUtils.clamp((d - r * 0.9) / 1.2, 0, 1);
      mats[i].opacity = 0.075 * inside;
    });
    const p = motes.current;
    if (!p || still) return;
    const t = clock.elapsedTime;
    const arr = dust.geo.attributes.position.array as Float32Array;
    LIGHTS.forEach(([x, z], li) => {
      for (let i = 0; i < PER; i += 1) {
        const k = (li * PER + i) * 3;
        // Slow turning drift, a slow fall that wraps back to the top: dust in still office air.
        const a = dust.seed[k] + t * 0.06 * (i % 2 ? 1 : -1);
        const h = (dust.seed[k + 1] + t * 0.012 * (1 + (i % 3) * 0.3)) % 1;
        const rr = dust.seed[k + 2];
        const px = x + Math.cos(a) * rr + Math.sin(t * 0.3 + i) * 0.04;
        const py = TOP - 0.05 - h * (H - 0.2);
        const pz = z + Math.sin(a) * rr;
        // A mote right in front of the lens is a big blurred disc, not dust: those step out of the way.
        const near = Math.hypot(px - camera.position.x, py - camera.position.y, pz - camera.position.z) < 1.6;
        arr[k] = px;
        arr[k + 1] = near ? -1000 : py;
        arr[k + 2] = pz;
      }
    });
    dust.geo.attributes.position.needsUpdate = true;
  });

  return (
    <group>
      {LIGHTS.map(([x, z, r], i) => (
        <mesh
          key={i}
          geometry={CONE}
          material={mats[i]}
          position={[x, TOP - H / 2, z]}
          scale={[r, H, r]}
          renderOrder={2}
          frustumCulled
        />
      ))}
      {/* Always mounted (so the world warm-up compiles it with everything else), only shown where it's cheap. */}
      <points
        ref={motes}
        geometry={dust.geo}
        material={dust.mat}
        frustumCulled={false}
        renderOrder={2}
        visible={q.effects && !coarse}
      />
    </group>
  );
}
