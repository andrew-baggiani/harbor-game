import { useEffect, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Draw-call saver for furniture built in code (floor 14 alone is a few hundred little boxes, cylinders and planes, one
 * draw call each). A moment after mounting, meshes that look alike (same material settings, see look()) and haven't moved
 * are baked into one mesh per look. The originals stay in the React tree (so props, refs and collisions are untouched)
 * but are taken off every render layer; the merged copy draws in their place with one of their own materials, so the
 * shader is one that's already compiled.
 *
 * Anything that moves or changes visibility is left alone: candidates are watched for a few seconds before merging,
 * and every frame after it. A merged mesh that moves or hides later is handed back to its original straight away.
 */

type Source = { mesh: THREE.Mesh; layers: number; matrix: THREE.Matrix4; visible: boolean; look: string; material: THREE.Material };
type Batch = { key: string; material: THREE.Material; sources: Source[]; merged: THREE.Mesh | null };

const WATCH_MS = 3000;

function eligible(o: THREE.Object3D): o is THREE.Mesh {
  const m = o as THREE.Mesh;
  if (!m.isMesh || (m as THREE.SkinnedMesh).isSkinnedMesh || (m as THREE.InstancedMesh).isInstancedMesh) return false;
  if (Array.isArray(m.material) || m.material.transparent || m.userData.noMerge) return false;
  // (Groups are fine: BoxGeometry and friends carry one per face, but with a single material they draw as one.)
  if (m.geometry.morphAttributes.position) return false;
  if (m.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;
  return true;
}

/**
 * Materials written inline in JSX are a new object per mesh even when they're identical, so batches group by what a
 * material looks like, not which object it is. Anything that could change the shader or the look is in here.
 */
function look(mat: THREE.Material): string {
  const m = mat as THREE.MeshPhysicalMaterial;
  const hex = (c?: THREE.Color) => (c ? c.getHexString() : "-");
  const tex = (t?: THREE.Texture | null) => (t ? t.uuid : "-");
  const n = (v: number | undefined) => (v === undefined ? "-" : v.toFixed(4));
  return [
    m.type,
    hex(m.color),
    hex(m.emissive),
    n(m.emissiveIntensity),
    n(m.roughness),
    n(m.metalness),
    n(m.opacity),
    n(m.envMapIntensity),
    m.side,
    m.toneMapped ? 1 : 0,
    m.fog ? 1 : 0,
    m.flatShading ? 1 : 0,
    m.vertexColors ? 1 : 0,
    m.depthWrite ? 1 : 0,
    m.depthTest ? 1 : 0,
    m.polygonOffset ? `${m.polygonOffsetFactor}/${m.polygonOffsetUnits}` : 0,
    n(m.alphaTest),
    m.wireframe ? 1 : 0,
    tex(m.map),
    tex(m.emissiveMap),
    tex(m.normalMap),
    tex(m.roughnessMap),
    tex(m.metalnessMap),
    tex(m.alphaMap),
    tex(m.lightMap),
    tex(m.aoMap),
    tex(m.envMap),
    m.customProgramCacheKey === THREE.Material.prototype.customProgramCacheKey ? "" : m.customProgramCacheKey(),
  ].join("|");
}

function keyOf(m: THREE.Mesh) {
  const g = m.geometry;
  const attrs = Object.keys(g.attributes).sort().join(",");
  return `${look(m.material as THREE.Material)}|${attrs}|${g.index ? 1 : 0}|${m.castShadow ? 1 : 0}${m.receiveShadow ? 1 : 0}|${m.renderOrder}`;
}

function shownTo(o: THREE.Object3D, root: THREE.Object3D) {
  for (let n: THREE.Object3D | null = o; n && n !== root; n = n.parent) if (!n.visible) return false;
  return true;
}

const same = (a: THREE.Matrix4, b: THREE.Matrix4) => {
  const x = a.elements;
  const y = b.elements;
  for (let i = 0; i < 16; i++) if (Math.abs(x[i] - y[i]) > 1e-5) return false;
  return true;
};

export function StaticMerge({ children, off = false }: { children: ReactNode; off?: boolean }) {
  const root = useRef<THREE.Group>(null);
  const holder = useRef<THREE.Group>(null);
  const batches = useRef<Batch[]>([]);
  const watched = useRef<Map<THREE.Mesh, Source> | null>(null);
  const phase = useRef<"wait" | "watch" | "live">("wait");

  const build = (b: Batch) => {
    const r = root.current;
    const h = holder.current;
    if (!r || !h) return;
    if (b.merged) {
      h.remove(b.merged);
      b.merged.geometry.dispose();
      b.merged = null;
    }
    if (b.sources.length < 2) {
      for (const s of b.sources) s.mesh.layers.mask = s.layers;
      return;
    }
    const inv = new THREE.Matrix4().copy(r.matrixWorld).invert();
    const parts = b.sources.map((s) => {
      const g = s.mesh.geometry.clone();
      g.clearGroups();
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, s.mesh.matrixWorld));
      return g;
    });
    const geo = mergeGeometries(parts, false);
    parts.forEach((p) => p.dispose());
    if (!geo) {
      for (const s of b.sources) s.mesh.layers.mask = s.layers;
      return;
    }
    const first = b.sources[0].mesh;
    // The first remaining source's material (a source that changed was just taken out, its material may differ now).
    b.material = b.sources[0].material;
    const merged = new THREE.Mesh(geo, b.material);
    merged.name = `merged:${first.name || first.type}`;
    merged.castShadow = first.castShadow;
    merged.receiveShadow = first.receiveShadow;
    merged.renderOrder = first.renderOrder;
    merged.layers.mask = b.sources[0].layers;
    merged.userData.noMerge = true;
    merged.matrixAutoUpdate = false;
    h.add(merged);
    merged.updateMatrixWorld(true);
    b.merged = merged;
    for (const s of b.sources) s.mesh.layers.disableAll();
  };

  useEffect(() => {
    if (off) return;
    const t = window.setTimeout(() => {
      const r = root.current;
      if (!r) return;
      r.updateMatrixWorld(true);
      const map = new Map<THREE.Mesh, Source>();
      r.traverse((o) => {
        if (o === holder.current || !eligible(o) || !shownTo(o, r)) return;
        map.set(o, { mesh: o, layers: o.layers.mask, matrix: o.matrixWorld.clone(), visible: true, look: look(o.material as THREE.Material), material: o.material as THREE.Material });
      });
      watched.current = map;
      phase.current = "watch";
      window.setTimeout(() => {
        const m = watched.current;
        const rr = root.current;
        if (!m || !rr) return;
        const groups = new Map<string, Batch>();
        for (const s of m.values()) {
          // Moved, hid or changed its look while we watched: animated, leave it be.
          if (!same(s.matrix, s.mesh.matrixWorld) || !shownTo(s.mesh, rr) || s.mesh.material !== s.material || look(s.material) !== s.look) continue;
          const k = keyOf(s.mesh);
          let b = groups.get(k);
          if (!b) groups.set(k, (b = { key: k, material: s.material, sources: [], merged: null }));
          b.sources.push(s);
        }
        batches.current = [...groups.values()].filter((b) => b.sources.length >= 2);
        for (const b of batches.current) build(b);
        phase.current = "live";
      }, WATCH_MS);
    }, 1500);
    return () => {
      window.clearTimeout(t);
      for (const b of batches.current) {
        for (const s of b.sources) s.mesh.layers.mask = s.layers;
        if (b.merged) {
          holder.current?.remove(b.merged);
          b.merged.geometry.dispose();
        }
      }
      batches.current = [];
      phase.current = "wait";
    };
  }, [off]);

  // Live: anything merged that moves, hides or changes its material goes back to drawing itself. Transforms and
  // visibility every frame; material looks (a string to build) a few times a second.
  const tick = useRef(0);
  useFrame(() => {
    if (phase.current !== "live") return;
    const r = root.current;
    if (!r) return;
    const looks = ++tick.current % 15 === 0;
    for (const b of batches.current) {
      let changed = false;
      for (let i = b.sources.length - 1; i >= 0; i--) {
        const s = b.sources[i];
        if (same(s.matrix, s.mesh.matrixWorld) && shownTo(s.mesh, r) && s.mesh.material === s.material && (!looks || look(s.material) === s.look)) continue;
        s.mesh.layers.mask = s.layers;
        b.sources.splice(i, 1);
        changed = true;
      }
      if (changed) build(b);
    }
  });

  return (
    <group ref={root}>
      {children}
      <group ref={holder} />
    </group>
  );
}
