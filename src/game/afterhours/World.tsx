import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { FILES, SLIPS, VISITORS, type Slip } from "@/content/afterhours";
import type { Find } from "@/content/week/play";
import { FindProp, Puff } from "@/game/weekplay/Scene";
import { GenChar } from "@/game/genchar";
import { Human } from "@/game/human";
import { OFFICE_Y, detailBoxes, type Box } from "@/game/layout";
import { DEVICE, useAfterHours } from "@/game/afterhours/store";

/**
 * After Hours in the world: the same floor 14, at night. A lighting and state change, not a new level.
 *
 * Everything here is mounted from the start and hidden, so the world warm-up (scenery.tsx WorldWarmup, which compiles
 * every material in the scene, hidden or not) has already compiled it before anyone files Monday. The props reuse the
 * finds' materials, the cast's bodies and plain standard/basic materials the floor already draws with. The lamps are
 * point lights inside the light budget (perf.tsx LightBudget holds the counts fixed), so turning the night on changes
 * uniforms only: no shader compiles mid-play.
 */
export function AfterHoursWorld() {
  const active = useAfterHours((s) => s.active);
  const bursts = useAfterHours((s) => s.bursts);
  const no = (typeof window !== "undefined" && (window as unknown as { __ahNo?: Record<string, boolean> }).__ahNo) || {};
  return (
    <>
      {!no.night && <NightLights active={active} />}
      <group visible={active} name="AfterHours">
        {!no.lamps && <Lamps />}
        {!no.slips && <Slips />}
        {!no.visitors && <Visitors />}
        {!no.device && <Device />}
        {!no.files && <Files />}
      </group>
      {bursts.map((b) => (
        <Puff key={b.key} x={b.x} y={b.y} z={b.z} />
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ the night */

const NIGHT = { lights: 0.2, lightMap: 0.42, pendants: 0.25 };

/** Dim floor 14 for the night (intensities only) and prop the closet door open; put everything back on the way out. */
function NightLights({ active }: { active: boolean }) {
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    if (!active) return;
    const undo: (() => void)[] = [];
    const v = new THREE.Vector3();
    const box = new THREE.Box3();
    const mats = new Set<THREE.Material>();
    scene.traverse((o) => {
      if (o.userData.afterHours) return;
      const light = o as THREE.PointLight;
      if (light.isPointLight || (light as unknown as THREE.SpotLight).isSpotLight) {
        o.getWorldPosition(v);
        if (v.y > OFFICE_Y - 1 && v.y < OFFICE_Y + 8) {
          const before = light.intensity;
          light.intensity = before * NIGHT.lights;
          undo.push(() => (light.intensity = before));
        }
        return;
      }
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      box.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
      const cy = (box.min.y + box.max.y) / 2;
      if (cy < OFFICE_Y - 1 || cy > OFFICE_Y + 4) return;
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const pendant = mesh.name.endsWith("Pendant_Light") || (mesh.parent?.name ?? "").endsWith("Pendant_Light");
      for (const m of list) {
        if (mats.has(m)) continue;
        const std = m as THREE.MeshStandardMaterial;
        if (std.lightMap) {
          mats.add(m);
          const before = std.lightMapIntensity;
          std.lightMapIntensity = before * NIGHT.lightMap;
          undo.push(() => (std.lightMapIntensity = before));
        } else if (pendant && std.emissive) {
          mats.add(m);
          const before = std.emissiveIntensity;
          std.emissiveIntensity = before * NIGHT.pendants;
          undo.push(() => (std.emissiveIntensity = before));
        }
      }
    });
    // The closet door, propped open by whoever was in there: the modeled door hides, an open one stands in the corridor.
    for (const name of ["ServerCloset_Door", "ServerCloset_Door_Sign"]) {
      const door = scene.getObjectByName(name);
      if (door && door.visible) {
        door.visible = false;
        undo.push(() => (door.visible = true));
      }
    }
    detailBoxes.push(OPEN_DOOR_BOX);
    undo.push(() => {
      const i = detailBoxes.indexOf(OPEN_DOOR_BOX);
      if (i >= 0) detailBoxes.splice(i, 1);
    });
    return () => undo.reverse().forEach((f) => f());
  }, [active, scene]);
  return null;
}

const OPEN_DOOR_BOX: Box = { minX: -2.8, maxX: -2.69, minZ: -14.36, maxZ: -13.46, minY: OFFICE_Y, maxY: OFFICE_Y + 2.2 };

/** A few lamps left on: your desk, the elevator bank, the east pods, the kitchen. Warm, short-range. */
const LAMPS: { x: number; y: number; z: number; i: number; d: number; c: string; desk?: boolean }[] = [
  { x: -6.95, y: OFFICE_Y + 0.74, z: -1.82, i: 5.5, d: 6.5, c: "#ffcf96", desk: true },
  { x: 1.5, y: OFFICE_Y + 2.7, z: -13.6, i: 7, d: 7.5, c: "#e9d9c0" },
  { x: 3.25, y: OFFICE_Y + 0.74, z: -7.25, i: 4.5, d: 6, c: "#ffcf96", desk: true },
  // inside the network closet, so the device reads from the doorway
  { x: -2.0, y: OFFICE_Y + 1.9, z: -14.75, i: 3.2, d: 3.2, c: "#d8e4f2" },
  { x: -4.55, y: OFFICE_Y + 0.74, z: -8.05, i: 4, d: 5.5, c: "#ffcf96", desk: true },
  { x: 7.4, y: OFFICE_Y + 2.6, z: -13.8, i: 4.5, d: 6, c: "#e9d9c0" },
];

function Lamps() {
  return (
    <group>
      {LAMPS.map((l, i) => (
        <group key={i} position={[l.x, l.y, l.z]}>
          <pointLight
            position={[0, l.desk ? 0.5 : 0, 0]}
            intensity={l.i}
            distance={l.d}
            decay={2}
            color={l.c}
            userData={{ afterHours: true }}
          />
          {l.desk ? (
            <>
              <mesh position={[0, 0.012, 0]}>
                <cylinderGeometry args={[0.07, 0.08, 0.024, 16]} />
                <meshStandardMaterial color="#1c1f24" roughness={0.6} />
              </mesh>
              <mesh position={[0, 0.22, 0]}>
                <cylinderGeometry args={[0.008, 0.008, 0.42, 6]} />
                <meshStandardMaterial color="#1c1f24" roughness={0.6} />
              </mesh>
              <mesh position={[0, 0.44, 0]}>
                <cylinderGeometry args={[0.05, 0.11, 0.1, 18, 1, true]} />
                <meshStandardMaterial color="#2a2d33" roughness={0.6} side={THREE.DoubleSide} emissive="#ffcf96" emissiveIntensity={0.12} />
              </mesh>
              <mesh position={[0, 0.4, 0]}>
                <sphereGeometry args={[0.03, 10, 8]} />
                <meshBasicMaterial color="#fff1d6" />
              </mesh>
            </>
          ) : null}
        </group>
      ))}
    </group>
  );
}

/* ------------------------------------------------------------------ 1. the sweep's slips */

function asFind(s: Slip): Find {
  return { id: `ah-${s.id}`, place: "f14", kind: s.kind === "laptop" ? "tablet" : s.kind, x: s.x, y: s.y, z: s.z, face: s.face, flat: s.flat, text: s.text, label: s.label, line: "", why: "" };
}

function Slips() {
  const fixed = useAfterHours((s) => s.fixed);
  return (
    <>
      {SLIPS.map((s) =>
        s.kind === "laptop" ? (
          <Laptop key={s.id} slip={s} locked={!!fixed[s.id]} />
        ) : (
          <group key={s.id} visible={!fixed[s.id]}>
            <FindProp find={asFind(s)} found={!!fixed[s.id]} />
          </group>
        ),
      )}
    </>
  );
}

/** Owen's laptop: a lid with the open session on it (a find's screen), on a dark base. Locked, the screen goes dark. */
function Laptop({ slip, locked }: { slip: Slip; locked: boolean }) {
  const screen = useMemo<Find>(() => ({ ...asFind(slip), x: 0, y: 0.085, z: 0, face: 0 }), [slip]);
  const dark = useMemo<Find>(() => ({ ...asFind(slip), id: "ah-laptop-locked", kind: "tablet", text: "Locked · Owen Hale", x: 0, y: 0.085, z: 0, face: 0 }), [slip]);
  return (
    <group position={[slip.x, slip.y, slip.z]} rotation={[0, slip.face ?? 0, 0]}>
      <mesh position={[0, 0.006, 0.075]}>
        <boxGeometry args={[0.27, 0.012, 0.19]} />
        <meshStandardMaterial color="#2b2f36" roughness={0.45} metalness={0.3} />
      </mesh>
      <group position={[0, 0, -0.02]} rotation={[-0.22, 0, 0]}>
        <mesh position={[0, 0.088, -0.004]}>
          <boxGeometry args={[0.27, 0.185, 0.006]} />
          <meshStandardMaterial color="#2b2f36" roughness={0.45} metalness={0.3} />
        </mesh>
        <group visible={!locked}>
          <FindProp find={screen} found={locked} />
        </group>
        <group visible={locked}>
          <FindProp find={dark} found />
        </group>
      </group>
    </group>
  );
}

/* ------------------------------------------------------------------ 2. the badge audit's visitors */

function Visitors() {
  const visitors = useAfterHours((s) => s.visitors);
  const panel = useAfterHours((s) => s.panel);
  return (
    <>
      {VISITORS.map((v) => {
        // Decided: they stay while you're talking to them, then they're gone (in through the door, or back down).
        const here = !visitors[v.id] || (panel?.kind === "visitor" && panel.id === v.id);
        return (
          <group key={v.id} position={[v.x, OFFICE_Y, v.z]} visible={here}>
            <GenChar url={`/assets/models/cast/${v.body}`} height={v.height} fallback={<Human gait="idle" tint="#3a4450" hair="#2a1d14" scale={v.height / 1.78} phase={0.4} />} />
          </group>
        );
      })}
    </>
  );
}

/* ------------------------------------------------------------------ 4. the device in the closet */

function Device() {
  const led = useRef<THREE.Mesh>(null);
  const reported = useAfterHours((s) => s.device.report);
  useFrame(({ clock }) => {
    if (led.current) led.current.visible = Math.sin(clock.elapsedTime * 7) > -0.2;
  });
  return (
    <group>
      {/* the closet door, propped open into the corridor */}
      <mesh position={[-2.745, OFFICE_Y + 1.07, -13.92]}>
        <boxGeometry args={[0.045, 2.13, 0.89]} />
        <meshStandardMaterial color="#3a3f47" roughness={0.55} />
      </mesh>
      <mesh position={[-2.745, OFFICE_Y + 0.01, -14.33]}>
        <boxGeometry args={[0.06, 0.02, 0.1]} />
        <meshStandardMaterial color="#c9a347" roughness={0.6} />
      </mesh>
      <group position={[DEVICE.x, DEVICE.y, DEVICE.z]}>
        <mesh>
          <boxGeometry args={[0.15, 0.045, 0.09]} />
          <meshStandardMaterial color="#15181c" roughness={0.4} />
        </mesh>
        <mesh ref={led} position={[0.05, 0.0, 0.0455]}>
          <boxGeometry args={[0.02, 0.012, 0.002]} />
          <meshBasicMaterial color={reported ? "#ffb347" : "#5cff8a"} />
        </mesh>
        {/* a short patch cable up into the switch */}
        <mesh position={[-0.02, 0.15, 0.03]} rotation={[0.25, 0, 0]}>
          <boxGeometry args={[0.012, 0.28, 0.012]} />
          <meshStandardMaterial color="#2f6fd6" roughness={0.6} />
        </mesh>
      </group>
    </group>
  );
}

/* ------------------------------------------------------------------ collectibles: Dry Run files */

function Files() {
  const files = useAfterHours((s) => s.files);
  return (
    <>
      {FILES.map((f) => (
        <group key={f.id} visible={!files[f.id]}>
          <FindProp
            find={{ id: `ah-${f.id}`, place: "f14", kind: "folder", x: f.x, y: f.y, z: f.z, face: f.face, flat: true, text: `DRY RUN · FILE 0${f.n}`, label: "Dry Run file", line: "", why: "" }}
            found={!!files[f.id]}
          />
        </group>
      ))}
    </>
  );
}
