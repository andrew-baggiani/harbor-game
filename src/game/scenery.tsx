import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { compileForPlay, keepLights } from "@/game/perf";
import { StaticMerge } from "@/game/merge";
import { loadGLTF, useGLTFOnce } from "@/game/models";
import { applyBakedLighting, hideReplaced } from "@/game/baked";
import { applyScreenImage, focus, registerScreen } from "@/game/focus";
import { MeshBVH } from "three-mesh-bvh";
import * as THREE from "three";
import { variantOf } from "@/game/scenarios";
import { setWorldHit, setWorldLive, walker } from "@/game/layout";
import { useHarbor, world } from "@/game/state";
import { FloorDetail } from "@/game/FloorDetail";
import { FloorLife } from "@/game/floorlife";
import { Haze } from "@/game/haze";

export const MODEL_BASE = "/assets/models/";
export const MODEL_FALLBACK = "https://raw.githubusercontent.com/andrew-baggiani/harbor-game/main/assets/models/";
export const GLTF_LIGHT_SCALE = 0.000055;
const SIMPLE_GLASS = true;
/** Floor 14's baked light, relative to the bake. */
const F14_EXPOSURE = 0.76;

const preloadGLTF = [
  "harbor_block.glb",
  "harbor_office_f14.glb",
  "harbor_props.glb",
  "vehicle_Company_Sedan_Navy.glb",
  "harbor_lobby_detail.glb",
  "harbor_f14_detail.glb",
  "harbor_elevator_cab.glb",
  "harbor_shaft_cut.glb",
  "harbor_security_props.glb",
  "harbor_monday_beats.glb",
  "harbor_lobby_baked.glb",
  "harbor_frontage_baked.glb",
  "harbor_f14_baked.glb",
  "harbor_cab_baked.glb",
] as const;

for (const file of preloadGLTF) void loadGLTF(`${MODEL_BASE}${file}`).catch(() => undefined);

type Entry = {
  object: THREE.Object3D;
  kind: "box" | "mesh";
  mesh?: THREE.Mesh;
  tree?: MeshBVH;
  dynamic: boolean;
  box: THREE.Box3;
  /** Smaller than a person in every direction: the walker still bumps into it, the camera ignores it. */
  small?: boolean;
  /** Rides with the elevator cab: its bounds and transform are measured on every query instead of cached. */
  moves?: boolean;
  /** Mesh colliders: world-space bounds, the inverse world matrix and its largest scale, cached for static meshes. */
  wbox?: THREE.Box3;
  inv?: THREE.Matrix4;
  scale?: number;
  cached?: boolean;
};

/**
 * Mesh colliders are hundreds of BVHs across the tower. Testing each one for every walk step and every camera ray
 * (with a matrix inverse each time) was about half the game's JavaScript per frame on floor 14, and three-mesh-bvh's
 * sphere test allocates as it goes (megabytes a frame, so GC hitches). So each mesh gets cached world bounds and a
 * cached inverse once, and queries skip every mesh whose bounds are nowhere near.
 */
function meshFrame(entry: Entry): Entry & { wbox: THREE.Box3; inv: THREE.Matrix4; scale: number } {
  const mesh = entry.mesh!;
  if (!entry.cached || entry.moves) {
    mesh.updateWorldMatrix(true, false);
    entry.inv ??= new THREE.Matrix4();
    entry.inv.copy(mesh.matrixWorld).invert();
    entry.scale = mesh.matrixWorld.getMaxScaleOnAxis() || 1;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    entry.wbox ??= new THREE.Box3();
    entry.wbox.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
    entry.cached = true;
  }
  return entry as Entry & { wbox: THREE.Box3; inv: THREE.Matrix4; scale: number };
}

/** Forget cached collider transforms (after the scene graph is rebuilt). */
function resetColliderCache() {
  for (const entry of colliders) entry.cached = false;
}

const _size = new THREE.Vector3();
/** Under this on its longest side (metres), a collider doesn't stop the camera. */
const CAMERA_IGNORES = 0.9;

const colliders: Entry[] = [];
/** Lightmaps attach after load and swap in new materials: the warm-up waits for them. */
const bakedReady: Promise<unknown>[] = [];
let ready = false;

/** getObjectByName walks the whole scene graph; these lookups run every frame, so cache them per root. */
const nameCache = new WeakMap<THREE.Object3D, Map<string, THREE.Object3D | null>>();
function byName(root: THREE.Object3D, name: string): THREE.Object3D | undefined {
  let m = nameCache.get(root);
  if (!m) {
    m = new Map();
    nameCache.set(root, m);
  }
  if (!m.has(name)) m.set(name, root.getObjectByName(name) ?? null);
  return m.get(name) ?? undefined;
}

type Hinge = { node: THREE.Object3D; restPos: THREE.Vector3; restQuat: THREE.Quaternion; minX: number; maxX: number; minZ: number; maxZ: number; deg: number };
const _hq = new THREE.Quaternion();
const _hv = new THREE.Vector3();
const _hy = new THREE.Vector3(0, 1, 0);
const _hm = new THREE.Matrix4();
const _hb = new THREE.Box3();

/**
 * A swing leaf (door, gate flap) whose node origin sits in the middle of the panel. Rotating the node itself turned
 * the panel about its centre, so it floated in the middle of the opening. Measure the panel in its own space once, so
 * it can swing about its hinge edge instead.
 */
function hingeOf(node: THREE.Object3D, deg: number): Hinge {
  node.updateWorldMatrix(true, true);
  const inv = _hm.copy(node.matrixWorld).invert();
  const box = new THREE.Box3();
  node.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const m = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
    box.union(_hb.copy(mesh.geometry.boundingBox!).applyMatrix4(m));
  });
  return { node, restPos: node.position.clone(), restQuat: node.quaternion.clone(), minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, deg };
}

/**
 * Swing a leaf open by t (0..1). The hinge is the leaf's outer edge (min x for a positive open angle, max x for a
 * negative one, as the models' open_deg says), at the corner on the side it swings toward, so the open leaf folds back
 * beside its frame instead of cutting into it. dir 1 swings the way the model says (-z), -1 the other way.
 */
function swing(h: Hinge, t: number, dir = 1, inset = 0.004) {
  const node = h.node;
  const sx = node.scale.x || 1;
  const sz = node.scale.z || 1;
  const pad = inset / sx;
  const hx = h.deg >= 0 ? h.minX + pad : h.maxX - pad;
  const hz = dir >= 0 ? h.minZ : h.maxZ;
  const angle = THREE.MathUtils.degToRad(Math.abs(h.deg)) * t * (h.deg >= 0 ? 1 : -1) * (dir >= 0 ? 1 : -1);
  // Where the hinge is in the parent's space at rest; the leaf turns about it.
  _hv.set(hx * sx, 0, hz * sz).applyQuaternion(h.restQuat);
  const px = h.restPos.x + _hv.x;
  const py = h.restPos.y + _hv.y;
  const pz = h.restPos.z + _hv.z;
  _hq.setFromAxisAngle(_hy, angle);
  node.quaternion.copy(h.restQuat).premultiply(_hq);
  _hv.set(hx * sx, 0, hz * sz).applyQuaternion(node.quaternion);
  node.position.set(px - _hv.x, py - _hv.y, pz - _hv.z);
}

function smoothstep01(t: number) {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

export function sceneryReady() {
  return ready;
}

const _center = new THREE.Vector3();
const _local = new THREE.Vector3();
const _sphere = new THREE.Sphere();

const SAMPLE_LOW = 0.45;
const SAMPLE_HIGH = 1.05;

function hitScenery(x: number, z: number, y: number, radius: number) {
  if (!ready) return false;
  const lowY = y + SAMPLE_LOW;
  const highY = y + SAMPLE_HIGH;
  for (const entry of colliders) {
    if (entry.kind === "box") {
      const box = entry.dynamic ? entry.box.setFromObject(entry.object) : entry.box;
      // Broadphase: the two samples span a short vertical capsule.
      if (x < box.min.x - radius || x > box.max.x + radius || z < box.min.z - radius || z > box.max.z + radius) continue;
      if (highY < box.min.y - radius || lowY > box.max.y + radius) continue;
      _center.set(x, lowY, z);
      if (box.distanceToPoint(_center) < radius) return true;
      _center.set(x, highY, z);
      if (box.distanceToPoint(_center) < radius) return true;
    } else if (entry.tree && entry.mesh) {
      const e = meshFrame(entry);
      const b = e.wbox;
      if (x < b.min.x - radius || x > b.max.x + radius || z < b.min.z - radius || z > b.max.z + radius) continue;
      if (highY < b.min.y - radius || lowY > b.max.y + radius) continue;
      _sphere.radius = radius / e.scale;
      _local.set(x, lowY, z).applyMatrix4(e.inv);
      _sphere.center.copy(_local);
      if (entry.tree.intersectsSphere(_sphere)) return true;
      _local.set(x, highY, z).applyMatrix4(e.inv);
      _sphere.center.copy(_local);
      if (entry.tree.intersectsSphere(_sphere)) return true;
    }
  }
  return false;
}

setWorldHit(hitScenery);

const _rayO = new THREE.Vector3();
const _rayD = new THREE.Vector3();
const _ray = new THREE.Ray();
const _localRay = new THREE.Ray();
const _boxHit = new THREE.Vector3();

/**
 * Distance from the focus point toward the camera before the first collider, or Infinity when nothing is in the way
 * (callers used to compare the returned full length against their own, and floating-point noise between the two read
 * as a hit on some frames: the camera pumped in and out as you walked). Small props are ignored: the camera may pass a
 * chair or a bin, but ducking in front of each one is what made it twitch along desks. Used to keep the follow camera
 * on the player's side of walls.
 */
export function cameraReach(fx: number, fy: number, fz: number, tx: number, ty: number, tz: number): number {
  _rayD.set(tx - fx, ty - fy, tz - fz);
  const len = _rayD.length();
  if (!ready || len < 1e-4) return len;
  _rayD.divideScalar(len);
  _rayO.set(fx, fy, fz);
  _ray.set(_rayO, _rayD);
  let best = Infinity;
  for (const entry of colliders) {
    if (entry.small || !entry.object.visible) continue;
    if (entry.kind === "box") {
      const box = entry.dynamic ? entry.box.setFromObject(entry.object) : entry.box;
      if (box.isEmpty() || box.containsPoint(_rayO)) continue;
      if (_ray.intersectBox(box, _boxHit)) best = Math.min(best, _rayO.distanceTo(_boxHit));
    } else if (entry.tree && entry.mesh) {
      const e = meshFrame(entry);
      // Broadphase: skip meshes the ray misses, or only meets beyond the camera or beyond a nearer hit.
      if (!e.wbox.containsPoint(_rayO)) {
        if (!_ray.intersectBox(e.wbox, _boxHit)) continue;
        const near = _rayO.distanceTo(_boxHit);
        if (near > len || near >= best) continue;
      }
      _localRay.copy(_ray).applyMatrix4(e.inv);
      const hit = entry.tree.raycastFirst(_localRay, THREE.DoubleSide);
      if (hit) best = Math.min(best, _rayO.distanceTo(hit.point.applyMatrix4(entry.mesh.matrixWorld)));
    }
  }
  // The lobby's street front is glass with no collider, so from deep in the lobby the camera backed out through it
  // and a mullion filled half the frame. Keep it inside once there's room (near the doors it may still look through).
  if (fy < 5 && fx > -10.7 && fx < 10.7 && fz < LOBBY_GLASS_Z && fz > -17.6 && _rayD.z > 1e-3) {
    const toGlass = (LOBBY_GLASS_Z - 0.12 - fz) / _rayD.z;
    if (toGlass < len && toGlass > 1.6) best = Math.min(best, toGlass);
  }
  return best;
}
const LOBBY_GLASS_Z = -0.8;

/** casts: whether this model's meshes throw moonlight shadows. Interiors don't need to: the street only sees people, cars and props. */
function prepare(root: THREE.Object3D, casts = true) {
  root.traverse((obj) => {
    const data = obj.userData as Record<string, unknown>;
    const light = obj as THREE.Light;
    if (light.isLight && data.harborLit !== 2) {
      if (!data.harborScaled) {
        light.intensity *= GLTF_LIGHT_SCALE;
        light.castShadow = false;
        const point = light as THREE.PointLight;
        const spot = light as THREE.SpotLight;
        if (point.isPointLight || spot.isSpotLight) {
          if (!point.distance) point.distance = 32;
          point.decay = 2;
        }
        data.harborScaled = true;
      }
      const point = light as THREE.PointLight;
      const spot = light as THREE.SpotLight;
      const lamp = obj.name;
      if (lamp.startsWith("Street_Sodium") || lamp.startsWith("Quay_Mast")) {
        light.color.set("#ff9d45");
        light.intensity = lamp.startsWith("Quay_Mast") ? 180 : 120;
        if (spot.isSpotLight) {
          spot.distance = 28;
          spot.angle = Math.max(spot.angle, 1.05);
          spot.penumbra = 0.65;
          spot.decay = 2;
        }
      } else if (lamp.startsWith("Lobby_Light")) {
        // Front-left hangs over reception, front-right and back-right over the directory.
        // The other back-row lights sit on the gate bank, which is already in the lightmap.
        const reception = lamp === "Lobby_Light_0";
        const directory = lamp === "Lobby_Light_2" || lamp === "Lobby_Light_5";
        if (reception) {
          light.color.set("#ffe3bf");
          light.intensity = 22;
          if (point.isPointLight) point.distance = 8;
        } else if (directory) {
          light.color.set("#f0d7b4");
          light.intensity = 14;
          if (point.isPointLight) point.distance = 9;
        } else if (lamp === "Lobby_Light_1") {
          light.color.set("#efe6d8");
          light.intensity = 8;
          if (point.isPointLight) point.distance = 11;
        } else {
          light.color.set("#c9d4e4");
          light.intensity = 4.5;
          if (point.isPointLight) point.distance = 10;
        }
        if (point.isPointLight) point.decay = 2;
      } else if (lamp.startsWith("F14_")) {
        // A night office, not a daytime one: a touch dimmer and warmer than the fixtures' daylight white.
        light.color.set("#efeae2");
        light.intensity = 10.5;
        if (point.isPointLight) point.distance = 16;
      } else if (lamp === "Elevator_Cab_Light") {
        light.color.set("#f1f4ff");
        light.intensity = 2.5;
        if (point.isPointLight) point.distance = 4;
      } else if (lamp.startsWith("Ship_Deck")) {
        light.color.set("#d5e4f2");
        light.intensity = 36;
        if (point.isPointLight) point.distance = 24;
      }
      data.harborLit = 2;
    }
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = casts;
    mesh.receiveShadow = true;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const physical = material as THREE.MeshPhysicalMaterial;
      if (SIMPLE_GLASS && physical.transmission > 0) {
        physical.transmission = 0;
        physical.transparent = true;
        physical.opacity = 0.25;
        physical.roughness = Math.min(physical.roughness, 0.12);
        physical.metalness = Math.min(physical.metalness, 0.08);
        physical.depthWrite = false;
      }
    }
    const pendant = mesh.name.endsWith("Pendant_Light") ? mesh.name : (mesh.parent?.name ?? "");
    if (pendant.endsWith("Pendant_Light") && !Array.isArray(mesh.material)) {
      const warm = pendant !== "Gate_Pendant_Light";
      const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
      mat.emissive = new THREE.Color(warm ? "#ffe3bf" : "#c5d0e0");
      mat.emissiveIntensity = warm ? 1.6 : 0.4;
      mesh.material = mat;
    }
  });
}

/**
 * Stop recomposing the local matrix of every node that never moves (three.js rebuilds each one from position,
 * rotation and scale every frame by default). Nodes in `moving` keep updating; their children keep following them,
 * because a parent that changes still pushes its new world matrix down. Returns what it froze, to undo.
 */
function freezeStatic(roots: THREE.Object3D[], moving: Set<THREE.Object3D>): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  for (const root of roots) {
    root.traverse((node) => {
      if (node === root || moving.has(node) || !node.matrixAutoUpdate) return;
      node.updateMatrix();
      node.matrixAutoUpdate = false;
      out.push(node);
    });
  }
  return out;
}

let collectMoving = false;
function collect(root: THREE.Object3D, moving = false) {
  collectMoving = moving;
  root.traverse((obj) => {
    if (!shown(obj)) return;
    const data = obj.userData as { collider?: string; surface?: string; role?: string; default_visible?: boolean };
    if (data.default_visible === false) return;
    if (data.collider !== "mesh" && data.collider !== "box") return;
    if (data.surface === "asphalt_wet" || data.surface === "concrete" || data.surface === "water") return;
    if (data.role === "glazing" || data.role === "vehicle" || data.role === "speed_gate_bank") return;
    const dynamic = data.role === "door" || data.role === "elevator_door";
    if (data.collider === "box") {
      const box = new THREE.Box3().setFromObject(obj);
      const small = !dynamic && !box.isEmpty() && Math.max(...box.getSize(_size).toArray()) < CAMERA_IGNORES;
      colliders.push({ object: obj, kind: "box", dynamic, box, small });
      return;
    }
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const tree = new MeshBVH(mesh.geometry);
      const box = new THREE.Box3().setFromObject(mesh);
      const small = !box.isEmpty() && Math.max(...box.getSize(_size).toArray()) < CAMERA_IGNORES;
      colliders.push({ object: obj, kind: "mesh", mesh, tree, dynamic: false, box: new THREE.Box3(), small, moves: collectMoving });
    });
  });
}

function shown(obj: THREE.Object3D) {
  for (let node: THREE.Object3D | null = obj; node; node = node.parent) {
    if (!node.visible) return false;
  }
  return true;
}

function applyDefaultVisible(root: THREE.Object3D) {
  root.traverse((obj) => {
    if ((obj.userData as { default_visible?: boolean }).default_visible === false) obj.visible = false;
  });
}

function hideNamed(root: THREE.Object3D, name: string) {
  const node = byName(root, name);
  if (node) node.visible = false;
}

let blinkT = 0;

const CAB_FLOORS = ["L", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14"];
const copDigits = new WeakMap<THREE.Object3D, Map<string, THREE.Object3D>>();

/**
 * The small display on the button panel came baked with a fixed "L": it's the one the cab camera can see (the main
 * readout sits above the doors, behind the camera), so the ride looked stuck on L until the doors opened. Give it a
 * copy of every floor digit from the main readout, scaled down and turned to face the panel's way, and show the
 * current one.
 */
function copReadout(root: THREE.Object3D) {
  let digits = copDigits.get(root);
  if (digits) return digits;
  digits = new Map();
  copDigits.set(root, digits);
  const cop = byName(root, "Elevator_Cab_COP_Display") as THREE.Mesh | undefined;
  const ref = byName(root, "Elevator_Cab_Indicator_L") as THREE.Mesh | undefined;
  if (!cop?.isMesh || !ref?.isMesh || !cop.parent) return digits;
  // The COP glyph is the main readout's "L" at a smaller scale; every digit shares the readout's frame.
  const k = cop.scale.x / ref.scale.x;
  for (const floor of CAB_FLOORS) {
    const src = byName(root, `Elevator_Cab_Indicator_${floor}`) as THREE.Mesh | undefined;
    if (!src?.isMesh) continue;
    const d = new THREE.Mesh(src.geometry, src.material);
    d.name = `Elevator_Cab_COP_Digit_${floor}`;
    d.position.copy(cop.position);
    d.quaternion.copy(cop.quaternion);
    d.scale.copy(src.scale).multiplyScalar(k);
    d.visible = false;
    cop.parent.add(d);
    digits.set(floor, d);
  }
  if (digits.size) cop.visible = false;
  return digits;
}

function showCabReadout(root: THREE.Object3D) {
  const cop = copReadout(root);
  for (const floor of CAB_FLOORS) {
    const on = floor === world.indicator;
    const node = byName(root, `Elevator_Cab_Indicator_${floor}`);
    if (node) node.visible = on;
    const small = cop.get(floor);
    if (small) small.visible = on;
  }
  const up = byName(root, "Elevator_Cab_Indicator_Up");
  const down = byName(root, "Elevator_Cab_Indicator_Down");
  if (up) up.visible = world.arrow === "up";
  if (down) down.visible = world.arrow === "down";
  for (const floor of ["14", "L"] as const) {
    const lit = byName(root, `Elevator_Cab_Button_${floor}_Lit`);
    const unlit = byName(root, `Elevator_Cab_Button_${floor}_Unlit`);
    const on = world.cabButton === floor;
    if (lit) lit.visible = on;
    if (unlit) unlit.visible = !on;
  }
}

function findNamed(roots: THREE.Object3D[], name: string) {
  for (const root of roots) {
    const node = byName(root, name);
    if (node) return node;
  }
  return null;
}

function showLanding(block: THREE.Object3D, office: THREE.Object3D, floor: THREE.Object3D, lobby: THREE.Object3D) {
  const roots = [block, office, floor, lobby];
  const pair = (litName: string, unlitName: string, on: boolean) => {
    const lit = findNamed(roots, litName);
    const unlit = findNamed(roots, unlitName);
    if (lit) lit.visible = on;
    if (unlit) unlit.visible = !on;
  };
  const atLobby = world.cabY < 10;
  pair("Elevator_Lobby_A_CallButton_Lit", "Elevator_Lobby_A_CallButton_Unlit", world.callLit && atLobby);
  pair("Elevator_F14_A_CallButton_Lit", "Elevator_F14_A_CallButton_Unlit", world.callLit && !atLobby);
  const lantern = (prefix: string, active: boolean, idle: "Up" | "Down") => {
    const shown = active && world.arrow === "up" ? `${prefix}_Up_Lit` : active && world.arrow === "down" ? `${prefix}_Down_Lit` : `${prefix}_${idle}_Unlit`;
    for (const name of [`${prefix}_Up_Lit`, `${prefix}_Up_Unlit`, `${prefix}_Down_Lit`, `${prefix}_Down_Unlit`]) {
      const node = findNamed(roots, name);
      if (node) node.visible = name === shown;
    }
  };
  lantern("Elevator_Lobby_A_Lantern", atLobby && world.arrow !== "", "Up");
  lantern("Elevator_F14_A_Lantern", !atLobby && world.arrow !== "", "Down");
  const lobbyL = findNamed(roots, "Elevator_Lobby_A_Indicator_L");
  const lobby14 = findNamed(roots, "Elevator_Lobby_A_Indicator_14");
  if (lobbyL) lobbyL.visible = true;
  if (lobby14) lobby14.visible = false;
  const floorL = findNamed(roots, "Elevator_F14_A_Indicator_L");
  const floor14 = findNamed(roots, "Elevator_F14_A_Indicator_14");
  if (floorL) floorL.visible = false;
  if (floor14) floor14.visible = true;
}

function showNamed(root: THREE.Object3D, name: string, visible: boolean) {
  if (!name) return;
  const node = byName(root, name);
  if (node) node.visible = visible;
}

function showMondayBeats(root: THREE.Object3D, floor: THREE.Object3D) {
  const updates = variantOf("MON-06-updates");
  const signin = variantOf("MON-07-signin");
  const mail = variantOf("MON-08-misdirect");
  const desk = variantOf("MON-09-cleandesk");
  showNamed(root, "Beat_Updates_Screen_Normal", world.updatesScreen === "normal");
  showNamed(root, updates?.screen_node ?? "", world.updatesScreen === "warn");
  showNamed(root, updates?.screen_node === "Beat_Updates_Screen_Warn_A" ? "Beat_Updates_Screen_Warn_B" : "Beat_Updates_Screen_Warn_A", false);
  showNamed(root, "Beat_Updates_Screen_Ticket", world.updatesScreen === "ticket");
  showNamed(root, "Beat_Signin_Phone_Screen_Dark", world.signinScreen === "dark");
  showNamed(root, signin?.screen_node ?? "", world.signinScreen === "alert");
  showNamed(root, signin?.screen_node === "Beat_Signin_Phone_Screen_Alert_A" ? "Beat_Signin_Phone_Screen_Alert_B" : "Beat_Signin_Phone_Screen_Alert_A", false);
  showNamed(root, "Beat_Signin_Phone_Screen_Secured", world.signinScreen === "secured");
  for (const name of ["Beat_Misdirect_Screen_Compose_A", "Beat_Misdirect_Screen_Compose_B", "Beat_Misdirect_Screen_Sent_A", "Beat_Misdirect_Screen_Sent_B"]) {
    showNamed(root, name, false);
  }
  if (world.misdirectScreen === "compose") showNamed(root, mail?.compose_node ?? "", true);
  if (world.misdirectScreen === "sent") showNamed(root, mail?.sent_node ?? "", true);
  showNamed(root, "Beat_CleanDesk_Printouts_A", world.printouts && desk?.printout_node === "Beat_CleanDesk_Printouts_A");
  showNamed(root, "Beat_CleanDesk_Printouts_B", world.printouts && desk?.printout_node === "Beat_CleanDesk_Printouts_B");
  showNamed(root, "Beat_CleanDesk_Sticky_Player", world.playerSticky);
  showNamed(root, "Beat_CleanDesk_PlayerScreen_Locked", world.lockScreen && desk?.lock_node === "Beat_CleanDesk_PlayerScreen_Locked");
  showNamed(root, "Beat_CleanDesk_Desk07Screen_Locked", world.lockScreen && desk?.lock_node === "Beat_CleanDesk_Desk07Screen_Locked");
  const note = byName(floor, "Sticky_Password_Desk07");
  if (note) note.visible = world.desk07Note && desk?.sticky_node === "Sticky_Password_Desk07";
  const phone = byName(root, "Beat_Signin_Phone");
  if (phone) {
    if (phone.userData.baseY == null) phone.userData.baseY = phone.position.y;
    const base = Number(phone.userData.baseY);
    phone.position.y = world.buzz > 0 ? base + Math.sin(world.buzz * 46) * 0.012 : base;
  }
}

function blinkRacks(root: THREE.Object3D, dt: number) {
  blinkT += dt;
  const a = byName(root, "ServerRack_LEDs_A");
  const b = byName(root, "ServerRack_LEDs_B");
  if (a) a.visible = Math.sin(blinkT * Math.PI * 2 * 2) > 0;
  if (b) b.visible = Math.sin(blinkT * Math.PI * 2 * 1.3 + Math.PI) > 0;
}

function showLed(root: THREE.Object3D, which: "off" | "red" | "green") {
  const off = byName(root, "BadgeReader_LED_Off");
  const red = byName(root, "BadgeReader_LED_Red");
  const green = byName(root, "BadgeReader_LED_Green");
  if (off) off.visible = which === "off";
  if (red) red.visible = which === "red";
  if (green) green.visible = which === "green";
}

/** Framed art, the directory, the whiteboard and two stickies: swapped onto the existing
 *  label materials by name, so the models don't need re-exporting. Images are pre-cropped to
 *  each frame's shape (see public/assets/textures/art). */
const ART: Record<string, string> = {
  "label_art_0.png": "lobby_art_0.webp",
  "label_art_1.png": "lobby_art_1.webp",
  "label_art_2.png": "lobby_art_2.webp",
  "label_directory.png": "directory.webp",
  "label_whiteboard.png": "whiteboard.webp",
  "label_sticky_green.png": "sticky_a.webp",
  "label_sticky_pink.png": "sticky_b.webp",
};
const artCache = new Map<string, THREE.Texture>();
const artLoader = new THREE.TextureLoader();
function artTexture(file: string) {
  let tex = artCache.get(file);
  if (!tex) {
    tex = artLoader.load(`/assets/textures/art/${file}`);
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    artCache.set(file, tex);
  }
  return tex;
}
function applyArt(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of materials as THREE.MeshStandardMaterial[]) {
      const key = Object.keys(ART).find((k) => m.name?.endsWith(k));
      if (!key) continue;
      const tex = artTexture(ART[key]);
      if (m.map) {
        tex.wrapS = m.map.wrapS;
        tex.wrapT = m.map.wrapT;
        tex.channel = m.map.channel;
      }
      m.map = tex;
      if (m.emissiveMap) m.emissiveMap = tex;
      m.needsUpdate = true;
    }
  });
}

export function HarborWorld() {
  const block = useGLTFOnce(`${MODEL_BASE}harbor_block.glb`);
  const office = useGLTFOnce(`${MODEL_BASE}harbor_office_f14.glb`);
  const props = useGLTFOnce(`${MODEL_BASE}harbor_props.glb`);
  const car = useGLTFOnce(`${MODEL_BASE}vehicle_Company_Sedan_Navy.glb`);
  const lobbyDetail = useGLTFOnce(`${MODEL_BASE}harbor_lobby_detail.glb`);
  const floorDetail = useGLTFOnce(`${MODEL_BASE}harbor_f14_detail.glb`);
  const cab = useGLTFOnce(`${MODEL_BASE}harbor_elevator_cab.glb`);
  const shaft = useGLTFOnce(`${MODEL_BASE}harbor_shaft_cut.glb`);
  const security = useGLTFOnce(`${MODEL_BASE}harbor_security_props.glb`);
  const beats = useGLTFOnce(`${MODEL_BASE}harbor_monday_beats.glb`);
  const lobbyBaked = useGLTFOnce(`${MODEL_BASE}harbor_lobby_baked.glb`);
  const frontBaked = useGLTFOnce(`${MODEL_BASE}harbor_frontage_baked.glb`);
  const f14Baked = useGLTFOnce(`${MODEL_BASE}harbor_f14_baked.glb`);
  const cabBaked = useGLTFOnce(`${MODEL_BASE}harbor_cab_baked.glb`);
  const beat = useHarbor((s) => s.beat);
  const doors = useRef<{ left: Hinge | null; right: Hinge | null }>({ left: null, right: null });
  const elev = useRef<THREE.Object3D[]>([]);
  const carRoot = useRef<THREE.Object3D | null>(null);
  const wheels = useRef<{ steer: boolean; bone: THREE.Object3D; rest: THREE.Quaternion }[]>([]);
  const spin = useRef(0);
  const flaps = useRef<{ hinge: Hinge; lane: number }[]>([]);
  const cabRoot = useRef<THREE.Object3D | null>(null);
  const f14Extra = useRef<THREE.Group>(null);
  // Only draw the floor you can see: floor 14's offices are behind solid walls from the street, and the
  // lobby is out of sight from floor 14. Both stay up during the elevator ride.
  useFrame(() => {
    const riding = !!world.ride && world.ride !== "idle";
    const up = walker.y > 20;
    const showF14 = up || riding;
    const showLobby = !up || riding;
    if (office.scene.visible !== showF14) {
      office.scene.visible = showF14;
      floorDetail.scene.visible = showF14;
      f14Baked.scene.visible = showF14;
    }
    if (f14Extra.current) f14Extra.current.visible = showF14;
    if (lobbyDetail.scene.visible !== showLobby) {
      lobbyDetail.scene.visible = showLobby;
      lobbyBaked.scene.visible = showLobby;
    }
  });

  const scenes = useMemo(() => {
    const loaded = [block, office, props, car, lobbyDetail, floorDetail, cab, shaft, security, beats];
    const interiors = new Set([office, lobbyDetail, floorDetail, cab, shaft]);
    for (const gltf of loaded) prepare(gltf.scene, !interiors.has(gltf));
    for (const gltf of [lobbyDetail, floorDetail, lobbyBaked, f14Baked]) applyArt(gltf.scene);
    // Desk monitor: register it for the desk zoom and show this shift's inbox on it,
    // the same picture the clickable inbox opens with, so the hand-off is invisible.
    const deskScreen = byName(office.scene, "Monitor_Player_Screen");
    if (deskScreen) {
      registerScreen("desk", deskScreen);
      applyScreenImage(deskScreen, `/assets/ui/desk_inbox_${focus.mailVariant === 0 ? "a" : "b"}.jpg?v=2`);
    }
    for (const gltf of [lobbyDetail, floorDetail, cab, shaft, security, beats]) applyDefaultVisible(gltf.scene);
    beats.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        material.polygonOffset = true;
        material.polygonOffsetFactor = -1;
        material.polygonOffsetUnits = -1;
      }
    });
    const parked = byName(block.scene, "Company_Sedan_Navy");
    if (parked) parked.visible = false;
    hideNamed(block.scene, "Harbor_Tower");
    hideNamed(block.scene, "Lobby_Interior");
    hideNamed(office.scene, "Office_F14_Shell");
    props.scene.visible = true;
    props.scene.traverse((obj) => {
      obj.visible = false;
    });
    props.scene.visible = true;
    security.scene.visible = false;
    cab.scene.visible = false;
    const baked = [lobbyBaked.scene, frontBaked.scene, f14Baked.scene, cabBaked.scene];
    const originals = [block.scene, office.scene, lobbyDetail.scene, floorDetail.scene, cab.scene, shaft.scene];
    for (const scene of baked) {
      prepare(scene, scene === frontBaked.scene);
      hideReplaced(scene, originals);
      // Floor 14 after hours: the bake has every panel on at full office brightness, which washed the walls out to white
      // (and greyed anything drawn over them). A touch lower reads as night with the lights on. A uniform, no recompile.
      const opts = scene === f14Baked.scene ? { exposure: F14_EXPOSURE } : {};
      bakedReady.push(applyBakedLighting(scene, MODEL_BASE, opts).catch(() => undefined));
    }
    // The tower's lit-window cells came in a flat cool grey (#b0bcc6 glow), which read as blank grey slabs above the
    // canopy in the end shot. Warm, dimmer office light reads as lit windows at night. Same material type: no recompile.
    const warmWindow = new Map<THREE.Material, THREE.Material>();
    for (const root of [...baked, block.scene, shaft.scene]) {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || Array.isArray(mesh.material)) return;
        let tower = false;
        for (let o: THREE.Object3D | null = mesh; o; o = o.parent) if (o.name.startsWith("Harbor_Tower")) tower = true;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (!tower || !mat.emissive || mat.emissive.getHex() !== 0xb0bcc6) return;
        let warm = warmWindow.get(mat) as THREE.MeshStandardMaterial | undefined;
        if (!warm) {
          warm = mat.clone();
          warm.color.set("#3a3126");
          warm.emissive.set("#e8c48a");
          warm.emissiveIntensity = 0.3;
          warmWindow.set(mat, warm);
        }
        mesh.material = warm;
      });
    }
    const cabRoot = byName(cab.scene, "Elevator_Cab");
    const cabShell = byName(cabBaked.scene, "Elevator_Cab_Shell_Baked");
    if (cabRoot && cabShell) cabRoot.add(cabShell);
    const bakedGate = byName(lobbyBaked.scene, "SpeedGate_Bank_Baked");
    if (bakedGate) bakedGate.visible = false;
    const liveGate = byName(lobbyDetail.scene, "SpeedGate_Bank");
    if (liveGate) liveGate.visible = true;
    for (const name of ["Elevator_Cab_Door_L", "Elevator_Cab_Door_R"]) {
      byName(cab.scene, name)?.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || mesh.userData.harborDoorMetal || Array.isArray(mesh.material)) return;
        const material = (mesh.material as THREE.MeshStandardMaterial).clone();
        material.metalness = 0.5;
        mesh.material = material;
        mesh.userData.harborDoorMetal = true;
      });
    }
    return {
      block: block.scene,
      office: office.scene,
      props: props.scene,
      car: car.scene,
      lobby: lobbyDetail.scene,
      floor: floorDetail.scene,
      cab: cab.scene,
      shaft: shaft.scene,
      security: security.scene,
      beats: beats.scene,
      lobbyBaked: lobbyBaked.scene,
      frontBaked: frontBaked.scene,
      f14Baked: f14Baked.scene,
    };
  }, [block, office, props, car, lobbyDetail, floorDetail, cab, shaft, security, beats, lobbyBaked, frontBaked, f14Baked, cabBaked]);

  useLayoutEffect(() => {
    colliders.length = 0;
    collect(block.scene);
    collect(office.scene);
    collect(lobbyDetail.scene);
    collect(floorDetail.scene);
    cab.scene.visible = true;
    collect(cab.scene, true);
    cab.scene.visible = false;
    collect(shaft.scene);
    collect(beats.scene);
    collect(lobbyBaked.scene);
    collect(frontBaked.scene);
    collect(f14Baked.scene);
    resetColliderCache();
    ready = true;
    setWorldLive(true);
    const left = byName(block.scene, "Lobby_Door_L");
    const right = byName(block.scene, "Lobby_Door_R");
    doors.current.left = left ? hingeOf(left, Number(left.userData.open_deg ?? 90)) : null;
    doors.current.right = right ? hingeOf(right, Number(right.userData.open_deg ?? -90)) : null;
    elev.current = [
      "Elevator_Lobby_A_Door_L",
      "Elevator_Lobby_A_Door_R",
      "Elevator_F14_A_Door_L",
      "Elevator_F14_A_Door_R",
      "Elevator_Cab_Door_L",
      "Elevator_Cab_Door_R",
    ]
      .map((name) => byName(block.scene, name) ?? byName(office.scene, name) ?? byName(cab.scene, name))
      .filter((node): node is THREE.Object3D => !!node);
    for (const door of elev.current) {
      door.userData.baseX = door.position.x;
      if (door.name.startsWith("Elevator_Cab")) door.userData.cab = true;
    }
    flaps.current = [];
    lobbyDetail.scene.traverse((obj) => {
      const data = obj.userData as { role?: string; lane?: number; open_deg?: number };
      if (data.role !== "turnstile") return;
      flaps.current.push({ hinge: hingeOf(obj, Number(data.open_deg ?? 90)), lane: Number(data.lane ?? 1) });
    });
    cabRoot.current = byName(cab.scene, "Elevator_Cab") ?? cab.scene;
    showLed(block.scene, "off");
    const root = byName(car.scene, "Company_Sedan_Navy") ?? car.scene;
    carRoot.current = root;
    wheels.current = [];
    root.traverse((obj) => {
      if (!obj.name.includes("Wheel_")) return;
      const steer = obj.name.endsWith("_FL") || obj.name.endsWith("_FR");
      wheels.current.push({ steer, bone: obj, rest: obj.quaternion.clone() });
    });
    const envelope = byName(office.scene, "Envelope_Mail");
    const ring = byName(office.scene, "DeskPhone_RingLight");
    if (envelope) envelope.visible = false;
    if (ring) ring.visible = false;
    // Everything else in the tower stands still: stop three.js recomposing thousands of local matrices every frame.
    const moving = new Set<THREE.Object3D>(
      [
        left,
        right,
        ...elev.current,
        ...flaps.current.map((f) => f.hinge.node),
        cabRoot.current,
        byName(props.scene, "Courier_BlankCard"),
        byName(props.scene, "Maya_Phone"),
        byName(props.scene, "Wire_Form"),
        byName(beats.scene, "Beat_Signin_Phone"),
      ].filter((n): n is THREE.Object3D => !!n),
    );
    const frozen = freezeStatic(
      [block.scene, office.scene, props.scene, lobbyDetail.scene, floorDetail.scene, cab.scene, shaft.scene, security.scene, beats.scene, lobbyBaked.scene, frontBaked.scene, f14Baked.scene],
      moving,
    );
    return () => {
      for (const node of frozen) node.matrixAutoUpdate = true;
      ready = false;
      setWorldLive(false);
      colliders.length = 0;
    };
  }, [
    block.scene,
    office.scene,
    car.scene,
    lobbyDetail.scene,
    floorDetail.scene,
    cab.scene,
    shaft.scene,
    beats.scene,
    lobbyBaked.scene,
    frontBaked.scene,
    f14Baked.scene,
    cabBaked.scene,
  ]);

  useFrame(({ scene }, raw) => {
    const dt = Math.min(raw, 0.05);
    const fog = scene.fog as THREE.Fog | null;
    if (fog && "near" in fog) {
      const indoors = world.py > 40 || (Math.abs(world.px) < 11 && world.pz < -0.8 && world.pz > -18);
      fog.near = indoors ? 45 : 16;
      fog.far = indoors ? 160 : 92;
    }
    // The doors swing on their hinges, eased in and out like a closer arm, away from whoever opened them.
    const doorEase = smoothstep01(world.doorT);
    if (doors.current.left) swing(doors.current.left, doorEase, world.doorDir, 0);
    if (doors.current.right) swing(doors.current.right, doorEase, world.doorDir, 0);
    showLed(block.scene, world.reader);

    const at14 = world.cabY > 10;
    for (const door of elev.current) {
      const level = door.userData.level;
      const is14 = level === 14 || level === "14" || door.name.includes("F14");
      const isCab = door.userData.cab === true;
      const open = isCab || (is14 ? at14 : !at14) ? world.elevDoor : 0;
      const base = Number(door.userData.baseX ?? door.position.x);
      const slide = Number(door.userData.slide_dist ?? (door.name.endsWith("_L") ? -0.72 : 0.72));
      // Eased like a real door operator: slow off the jamb, slow into the pocket (it moved at a constant speed and stopped dead).
      door.position.x = base + slide * smoothstep01(open);
    }
    for (const flap of flaps.current) {
      const t = world.laneT[flap.lane - 1] ?? 0;
      swing(flap.hinge, smoothstep01(t), world.laneDir[flap.lane - 1] ?? 1);
      const readerOn = t > 0.15 ? "Green" : "Off";
      for (const state of ["Off", "Red", "Green"]) {
        const led = byName(lobbyDetail.scene, `Turnstile_L${flap.lane}_Reader_LED_${state}`);
        if (led) led.visible = state === readerOn;
      }
    }
    // The readers don't move: find them once.
    if (!world.gatePoints.length) {
      const points: { lane: number; x: number; z: number }[] = [];
      const gateBox = new THREE.Box3();
      for (let lane = 1; lane <= 4; lane += 1) {
        const reader = byName(lobbyDetail.scene, `Turnstile_L${lane}_Reader`);
        if (!reader) continue;
        gateBox.setFromObject(reader);
        if (gateBox.isEmpty()) continue;
        gateBox.getCenter(_center);
        points.push({ lane, x: _center.x, z: _center.z });
      }
      world.gatePoints = points;
    }
    const call = byName(lobbyDetail.scene, "Elevator_Lobby_A_CallButton");
    if (call) {
      call.getWorldPosition(_center);
      world.callX = _center.x;
      world.callZ = _center.z;
    }

    const cabNode = cabRoot.current;
    if (cabNode) {
      cab.scene.visible = world.cabShown;
      cabNode.position.set(1.5, world.cabY, world.cabZ);
    }
    showCabReadout(cab.scene);
    showLanding(block.scene, office.scene, floorDetail.scene, lobbyDetail.scene);
    blinkRacks(floorDetail.scene, raw);
    showMondayBeats(beats.scene, floorDetail.scene);

    const envelope = byName(office.scene, "Envelope_Mail");
    const ring = byName(office.scene, "DeskPhone_RingLight");
    if (envelope) envelope.visible = beat === "desk";
    if (ring) ring.visible = beat === "phone";

    const card = byName(props.scene, "Courier_BlankCard");
    if (card) {
      card.visible = world.badgeOut > 0 && world.guyVisible;
      card.position.set(world.guyX + 0.22, 1.2, world.guyZ + 0.28);
      card.rotation.set(-0.5, 0.2, 0.4);
    }
    const phone = byName(props.scene, "Maya_Phone");
    const form = byName(props.scene, "Wire_Form");
    const showMaya = beat === "maya";
    if (phone) {
      phone.visible = showMaya;
      phone.position.set(3.15, 51.15, -14.45);
    }
    if (form) {
      form.visible = showMaya;
      form.position.set(3.45, 51.2, -14.55);
    }

    const live = world.driving;
    const root = carRoot.current;
    if (root) {
      root.position.set(world.carX, -0.15, world.carZ);
      root.rotation.order = "YXZ";
      root.rotation.y = Math.PI / 2 - world.carYaw;
      root.rotation.z = live ? world.carRoll : 0;
    }
    spin.current += world.carSpeed * dt * 1.6;
    for (const wheel of wheels.current) {
      wheel.bone.quaternion.copy(wheel.rest);
      if (wheel.steer) wheel.bone.rotateY(world.wheelSteer);
      wheel.bone.rotateX(spin.current);
    }
  });

  return (
    <group>
      <primitive object={scenes.block} />
      <primitive object={scenes.office} />
      <primitive object={scenes.props} />
      <primitive object={scenes.car} />
      <primitive object={scenes.lobby} />
      <primitive object={scenes.floor} />
      <primitive object={scenes.shaft} />
      <primitive object={scenes.cab} />
      <primitive object={scenes.security} />
      <primitive object={scenes.beats} />
      <primitive object={scenes.lobbyBaked} />
      <primitive object={scenes.frontBaked} />
      <primitive object={scenes.f14Baked} />
      <group ref={f14Extra}>
        <StaticMerge>
          <FloorDetail />
        </StaticMerge>
        <FloorLife />
        <Haze />
      </group>
      <pointLight position={[0, 6.5, 26]} color="#9eb6cc" intensity={18} distance={42} decay={2} />
      <Ring />
      <WorldWarmup />
    </group>
  );
}

/**
 * Compiles every material in the building once it has loaded, while the title screen is up. three.js compiles a
 * material the first time it's drawn, so before this, floor 14 compiled in the middle of the elevator ride and the
 * lobby again on the way down: a freeze of a second or more each time. compile() walks hidden objects too, so the
 * floors you can't see yet are included.
 */
/** Where the tower is in getting ready: models downloading, shaders compiling, or ready to play without hitches. */
export type WarmPhase = "loading" | "compiling" | "ready";
let warmPhase: WarmPhase = "loading";
const warmSubs = new Set<() => void>();
const emitWarm = () => warmSubs.forEach((f) => f());
export function worldPhase(): WarmPhase {
  return warmPhase;
}
export function onWorldPhase(f: () => void): () => void {
  warmSubs.add(f);
  return () => warmSubs.delete(f);
}

function WorldWarmup() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    let cancelled = false;
    const id = window.setTimeout(() => {
      void Promise.allSettled(bakedReady).then(() => {
        if (cancelled) return;
        keepLights(scene);
        warmPhase = "compiling";
        emitWarm();
        const done = () => {
          warmPhase = "ready";
          emitWarm();
        };
        if (!(window as any).__noWarm) compileForPlay(gl, scene, camera).then(done, done);
        else done();
      });
    }, 1200);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [gl, scene, camera]);
  return null;
}

function Ring() {
  const mesh = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!mesh.current) return;
    mesh.current.visible = !world.driving;
    mesh.current.position.set(world.carX, 0.06, world.carZ);
    const s = 1 + Math.sin(clock.elapsedTime * 3) * 0.06;
    mesh.current.scale.set(s, s, 1);
  });
  return (
    <mesh ref={mesh} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[2.15, 2.36, 40]} />
      <meshBasicMaterial color="#e7c48a" transparent opacity={0.85} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  );
}
