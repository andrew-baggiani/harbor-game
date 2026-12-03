import { Canvas } from "@react-three/fiber";
import { Suspense } from "react";
import { GenChar } from "@/game/genchar";

// Marketing render: the playable four and the recurring cast side by side on a transparent background.
// /lab/lineup?set=players|cast
const C = "/assets/models/cast/";
const SETS: Record<string, { url: string; h: number }[]> = {
  players: [
    { url: C + "player-priya.glb", h: 1.65 },
    { url: C + "player-marcus.glb", h: 1.83 },
    { url: C + "player-jen.glb", h: 1.68 },
    { url: C + "player-danny.glb", h: 1.75 },
  ],
  cast: [
    { url: C + "courier.glb", h: 1.8 },
    { url: C + "night-desk.glb", h: 1.68 },
    { url: C + "maya.glb", h: 1.66 },
    { url: C + "next-desk.glb", h: 1.8 },
    { url: C + "admin-peer.glb", h: 1.73 },
    { url: C + "contractor.glb", h: 1.78 },
    { url: C + "last-day.glb", h: 1.76 },
    { url: C + "at-home.glb", h: 1.66 },
  ],
};

export function LineupView() {
  const q = typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(window.location.search);
  const which = q.get("set") ?? "players";
  const one = q.get("one");
  // ?one=<file>&h=<metres>: a single tall portrait, framed head to toe.
  const list = one ? [{ url: C + one, h: Number(q.get("h") ?? 1.75) }] : (SETS[which] ?? SETS.players!);
  const gap = which === "cast" ? 0.95 : 1.1;
  const span = (list.length - 1) * gap;
  return (
    <div className="h-dvh w-full" style={{ background: "transparent" }}>
      <Canvas gl={{ alpha: true, antialias: true, preserveDrawingBuffer: true }} dpr={2} camera={{ fov: 20, position: one ? [0.35, 1.05, 6.1] : [0, 1.0, span * 1.25 + 6] }} onCreated={({ gl, camera }) => { gl.setClearColor(0x000000, 0); camera.lookAt(0, 0.92, 0); }}>
        <hemisphereLight args={["#fff6e8", "#2a2f3a", 1.1]} />
        <directionalLight position={[3, 5, 6]} intensity={2.2} />
        <directionalLight position={[-4, 3, -3]} intensity={1.2} color="#9fb4ff" />
        {list.map((c, i) => (
          <group key={c.url} position={[i * gap - span / 2, 0, (i % 2) * -0.25]}>
            <Suspense fallback={null}>
              <GenChar url={c.url} height={c.h} fallback={null} />
            </Suspense>
          </group>
        ))}
      </Canvas>
    </div>
  );
}
