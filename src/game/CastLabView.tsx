import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { useState } from "react";
import * as THREE from "three";
import type { CastSlot } from "@/content/week/types";
import { CastActor } from "@/game/cast";
import { Figure } from "@/game/draw";
import { GenChar } from "@/game/genchar";
import { Human } from "@/game/human";
import { NightStage } from "@/game/weekplay/HarborStage";

/** ?model=/assets/models/cast/courier.glb: the generated character beside today's shared body, standing (and
 * walking with &walk=1), to compare before swapping one in. */
function Compare({ url, walk }: { url: string; walk: boolean }) {
  const speed = () => (walk ? 1.4 : 0);
  return (
    <div className="relative h-dvh w-full bg-[#1a1d22]">
      <Canvas shadows camera={{ fov: 30, position: [0, 1.4, 5.2] }} onCreated={({ gl }) => gl.setClearColor("#2a2e35")}>
        <ambientLight intensity={0.7} />
        <directionalLight position={[2, 4, 3]} intensity={1.8} castShadow />
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <circleGeometry args={[3, 48]} />
          <meshStandardMaterial color="#3a3f47" />
        </mesh>
        <group position={[-0.7, 0, 0]}>
          <Human gait="idle" tint="#8d3d28" hair="#1a120e" scale={1.12} phase={1.4} speedOf={speed} />
        </group>
        <group position={[0.7, 0, 0]}>
          <GenChar url={url} height={1.8} speedOf={speed} fallback={null} />
        </group>
        <OrbitControls target={[0, 1, 0]} />
      </Canvas>
      <p className="absolute left-6 top-6 text-sm text-[#d8d2c4]">Left: today's shared body · Right: {url.split("/").pop()}</p>
    </div>
  );
}

export function CastLabView() {
  const q = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const model = q?.get("model");
  if (model) return <Compare url={model} walk={q?.get("walk") === "1"} />;
  return <Turntable />;
}

function Turntable() {
  const slot = ((typeof window !== "undefined" && new URLSearchParams(window.location.search).get("slot")) || "night-desk") as CastSlot;
  const [talking, setTalking] = useState(false);
  return (
    <div className="relative h-dvh w-full bg-[#1a1d22]">
      <Canvas camera={{ fov: 30, position: [0.6, 1.55, 2.6] }} onCreated={({ gl }) => gl.setClearColor("#2a2e35")}>
        <NightStage warm>
          <ambientLight intensity={0.6} />
          <directionalLight position={[2, 3, 3]} intensity={1.6} />
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[1.5, 48]} />
            <meshStandardMaterial color="#3a3f47" side={THREE.DoubleSide} />
          </mesh>
          <CastActor slot={slot} talking={talking} fallback={<Figure />} />
        </NightStage>
        <OrbitControls target={[0, 1.2, 0]} />
      </Canvas>
      <button type="button" onClick={() => setTalking((v) => !v)} className="absolute bottom-6 left-6 rounded-full bg-[#c4a574] px-4 py-2 font-game text-sm text-[#14110c]">
        {talking ? "STOP TALKING" : "TALK"}
      </button>
    </div>
  );
}
