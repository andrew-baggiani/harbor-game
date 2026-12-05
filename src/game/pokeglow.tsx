import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

/**
 * The glow on whatever the Space prompt is about: a soft gold halo on the object and a ring on the floor under it,
 * pulsing gently so it reads at a glance. With prefers-reduced-motion it holds still, just bright.
 *
 * No lights (a light would change the scene's light count and recompile every shader), unlit materials only. The halo
 * draws over the object (no depth test) so a desk or a printer can't swallow it; it's soft enough not to hide it.
 */
export type GlowSpot = { x: number; y: number; z: number; s?: number; floor?: number } | null;

let haloTex: THREE.Texture | null = null;
function halo(): THREE.Texture {
  if (haloTex) return haloTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  // A soft fill with a bright rim: reads as "this one" even over a lit wall, without hiding what's inside it.
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,240,205,0.55)");
  g.addColorStop(0.45, "rgba(255,225,170,0.32)");
  g.addColorStop(0.72, "rgba(255,220,160,0.55)");
  g.addColorStop(0.8, "rgba(255,236,200,1)");
  g.addColorStop(0.88, "rgba(255,214,140,0.45)");
  g.addColorStop(1, "rgba(255,214,140,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  haloTex = new THREE.CanvasTexture(c);
  haloTex.colorSpace = THREE.SRGBColorSpace;
  return haloTex;
}

function useReducedMotion() {
  const ref = useRef(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    ref.current = mq.matches;
    const on = () => (ref.current = mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return ref;
}

export function PokeGlow({ at }: { at: () => GlowSpot }) {
  const group = useRef<THREE.Group>(null);
  const glow = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const still = useReducedMotion();
  const state = useRef({ a: 0, key: "" });
  const haloMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: halo(),
        color: new THREE.Color(1.5, 1.2, 0.75),
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        fog: false,
      }),
    [],
  );
  const ringMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.5, 1.15, 0.6),
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        side: THREE.DoubleSide,
        fog: false,
      }),
    [],
  );
  useEffect(
    () => () => {
      haloMat.dispose();
      ringMat.dispose();
    },
    [haloMat, ringMat],
  );
  useFrame(({ camera, clock, invalidate }, raw) => {
    const g = group.current;
    if (!g || !glow.current || !ring.current) return;
    const dt = Math.min(raw, 0.05);
    const spot = at();
    const st = state.current;
    const key = spot ? `${spot.x.toFixed(1)},${spot.y.toFixed(1)},${spot.z.toFixed(1)}` : "";
    // A new target fades in from nothing rather than sliding over from the last one.
    if (key !== st.key) {
      if (spot && st.key && st.a > 0.05) st.a = 0;
      st.key = key;
    }
    st.a += ((spot ? 1 : 0) - st.a) * (1 - Math.exp(-(spot ? 9 : 14) * dt));
    const visible = st.a > 0.01 && !!spot;
    g.visible = visible;
    if (!visible || !spot) return;
    const s = spot.s ?? 1;
    const t = clock.elapsedTime;
    // Two breaths a second or so; still and bright with reduced motion.
    const beat = still.current ? 1 : 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(t * 4.2));
    g.position.set(spot.x, spot.y, spot.z);
    glow.current.quaternion.copy(camera.quaternion);
    // Never bigger than about ten degrees of the view: up close (a ceiling camera over your head) a full-size halo
    // turned into a blinding disc.
    const cd = Math.hypot(camera.position.x - spot.x, camera.position.y - spot.y, camera.position.z - spot.z);
    glow.current.scale.setScalar(Math.min(s * 1.35, cd * 0.2) * (still.current ? 1 : 0.94 + 0.06 * beat));
    haloMat.opacity = beat * st.a;
    const floor = spot.floor ?? spot.y - Math.max(0.5, Math.min(1.3, spot.y - Math.floor(spot.y / 50.6) * 50.6));
    ring.current.position.set(0, floor - spot.y + 0.03, 0);
    const grow = still.current ? 1 : 1 + 0.12 * (0.5 + 0.5 * Math.sin(t * 4.2));
    ring.current.scale.setScalar(s * 0.75 * grow);
    ringMat.opacity = 0.8 * beat * st.a;
    invalidate();
  });
  return (
    <group ref={group} visible={false}>
      <mesh ref={glow} material={haloMat} renderOrder={20}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <mesh ref={ring} material={ringMat} rotation={[-Math.PI / 2, 0, 0]} renderOrder={19}>
        <ringGeometry args={[0.42, 0.5, 48]} />
      </mesh>
    </group>
  );
}
