import { Canvas, useFrame } from "@react-three/fiber";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import type * as THREE from "three";
import { GenChar } from "@/game/genchar";
import { PLAYERS, readPlayer, savePlayer, type PlayerDef, type PlayerId } from "@/game/players";

// "Pick who you are": the four playable people standing side by side on one stage. Shown before the first night,
// and again from the pause menu.

const SPACING = 1.25;

export function PlayerPicker({ onPick, current }: { onPick: (p: PlayerDef) => void; current?: PlayerId | null }) {
  const [hover, setHover] = useState<PlayerId | null>(current ?? null);
  const pick = (p: PlayerDef) => {
    savePlayer(p.id);
    onPick(p);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (n >= 1 && n <= PLAYERS.length) pick(PLAYERS[n - 1]!);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-[#0b0e14] text-[#f4f0e6]">
      <div className="px-6 pt-8 text-center">
        <p className="font-game text-xs tracking-[0.24em] text-[#c4a574]">FLOOR 14 · NEW HIRE</p>
        <h1 className="mt-2 font-display text-4xl">Who are you?</h1>
        <p className="mt-2 text-sm text-[#a8a59c]">Pick who you'll play this week. You can change it any time from the menu.</p>
      </div>
      <div className="relative min-h-0 flex-1">
        <Canvas shadows camera={{ fov: 30, position: [0, 1.05, 5.9] }} onCreated={({ camera }) => camera.lookAt(0, 0.92, 0)} dpr={[1, 1.5]}>
          <color attach="background" args={["#0b0e14"]} />
          <ambientLight intensity={0.55} />
          <directionalLight position={[2.5, 5, 4]} intensity={1.7} castShadow />
          <spotLight position={[0, 6, 2]} angle={0.7} penumbra={0.8} intensity={30} color="#ffe3b8" />
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <circleGeometry args={[4.2, 64]} />
            <meshStandardMaterial color="#1b2029" />
          </mesh>
          {PLAYERS.map((p, i) => (
            <Stepper key={p.id} x={(i - (PLAYERS.length - 1) / 2) * SPACING} forward={hover === p.id}>
              {(speedOf) => (
                <>
                  <Stand>
                    <GenChar url={p.url} height={p.height} speedOf={speedOf} fallback={null} />
                  </Stand>
                  {/* An invisible column to point at and click. */}
                  <mesh position={[0, 0.9, 0]} onPointerOver={() => setHover(p.id)} onClick={() => pick(p)} visible={false}>
                    <boxGeometry args={[0.9, 1.9, 0.6]} />
                  </mesh>
                </>
              )}
            </Stepper>
          ))}
        </Canvas>
      </div>
      <div className="mx-auto grid w-full max-w-4xl grid-cols-2 gap-2 px-4 pb-6 sm:grid-cols-4">
        {PLAYERS.map((p, i) => (
          <button
            key={p.id}
            type="button"
            onMouseEnter={() => setHover(p.id)}
            onFocus={() => setHover(p.id)}
            onClick={() => pick(p)}
            className={`rounded-xl border px-3 py-3 text-left transition ${hover === p.id ? "border-[#c4a574] bg-white/[0.07]" : "border-white/10 bg-white/[0.03]"}`}
          >
            <span className="font-game text-xs text-[#c4a574]">{i + 1}</span> <span className="font-semibold">{p.name}</span>
            <span className="mt-0.5 block text-xs text-[#a8a59c]">{p.line}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The hovered person takes a real step toward you (walking), and steps back when you move on. */
const STEP = 0.42; // metres
const STEP_SPEED = 0.9; // m/s, an easy pace

function Stepper({ x, forward, children }: { x: number; forward: boolean; children: (speedOf: () => number) => ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const z = useRef(0);
  const v = useRef(0);
  useFrame((_, dt) => {
    const target = forward ? STEP : 0;
    const d = target - z.current;
    // Ease in and out of the step so it starts and lands like a footfall, not a slide.
    const want = Math.abs(d) < 0.005 ? 0 : Math.sign(d) * Math.min(STEP_SPEED, Math.abs(d) * 4 + 0.25);
    v.current += (want - v.current) * Math.min(1, dt * 10);
    z.current += v.current * Math.min(dt, 0.05);
    if (Math.sign(target - z.current) !== Math.sign(d)) {
      z.current = target;
      v.current = 0;
    }
    if (ref.current) ref.current.position.set(x, 0, z.current);
  });
  return <group ref={ref}>{children(() => v.current)}</group>;
}

function Stand({ children }: { children: ReactNode }) {
  return <Suspense fallback={null}>{children}</Suspense>;
}

/** Shows the picker the first time; after that, straight through. */
export function PlayerGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"checking" | "pick" | "ok">("checking");
  useEffect(() => {
    setState(readPlayer() ? "ok" : "pick");
  }, []);
  if (state === "checking") return null;
  if (state === "pick") return <PlayerPicker onPick={() => setState("ok")} />;
  return <>{children}</>;
}

/** A menu button that reopens the picker. */
export function ChangeCharacter({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState<PlayerDef | null>(null);
  useEffect(() => setNow(readPlayer()), [open]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        <span>Character</span>
        <span className="text-sm text-[#c4a574]">{now?.name ?? "Pick one"}</span>
      </button>
      {open && <PlayerPicker current={now?.id} onPick={() => setOpen(false)} />}
    </>
  );
}
