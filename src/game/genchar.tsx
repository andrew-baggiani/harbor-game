import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { loadGLTF, useGLTFOnce } from "@/game/models";
import { compileForPlay, keepLights } from "@/game/perf";

/**
 * Generated characters: image -> 3D -> auto-rig -> idle and walk clips (Higgsfield / Meshy), merged into one GLB with
 * scripts/pack-character.mjs. Each file carries its own skeleton and its own "idle" and "walk" clips, so nothing is
 * retargeted: the clips were made for that body. The walk blends in with speed.
 */
export function GenChar({ url, fallback, speedOf, height = 1.78 }: { url: string; fallback: ReactNode; speedOf?: () => number; height?: number }) {
  return (
    <Suspense fallback={fallback}>
      <Body url={url} speedOf={speedOf} height={height} />
    </Suspense>
  );
}

function Body({ url, speedOf, height }: { url: string; speedOf?: () => number; height: number }) {
  const gltf = useGLTFOnce(url);
  const root = useMemo(() => {
    const r = clone(gltf.scene);
    r.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false; // skinned bounds don't follow the pose
      }
    });
    // Stand on the floor at the asked height, whatever units the generator used. Measure the skinned pose (precise),
    // not the raw mesh: generated rigs often hang a metre-sized mesh under a 0.01-scaled armature.
    r.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(r, true);
    const h = box.max.y - box.min.y || 1;
    const s = height / h;
    r.scale.setScalar(s);
    r.position.y = -box.min.y * s;
    return r;
  }, [gltf, height]);
  // Measured before the mixer below ever poses the body: how far each clip lifts or sinks the feet against the bind
  // pose the height was fitted on (see clipGround).
  const ground = useMemo(() => clipGround(root, gltf.animations), [root, gltf]);
  const mixer = useMemo(() => new THREE.AnimationMixer(root), [root]);
  const acts = useRef<{ idle?: THREE.AnimationAction; walk?: THREE.AnimationAction; run?: THREE.AnimationAction }>({});
  // A layout effect, so the clips are playing before the body can be drawn: never a frame in the bind (T) pose.
  useLayoutEffect(() => {
    const find = (n: string) => gltf.animations.find((a) => a.name.toLowerCase().includes(n));
    const idle = find("idle");
    const walk = find("walk");
    const run = find("run");
    const play = (c?: THREE.AnimationClip) => (c ? mixer.clipAction(c).play() : undefined);
    acts.current = { idle: play(idle), walk: play(walk), run: play(run) };
    acts.current.walk?.setEffectiveWeight(0);
    acts.current.run?.setEffectiveWeight(0);
    // Different people shouldn't breathe in step.
    mixer.setTime(Math.random() * 3);
    root.position.y = ground.base + ground.idle;
    return () => {
      mixer.stopAllAction();
    };
  }, [gltf, mixer, root, ground]);
  const arms = useMemo(() => findArms(root), [root]);
  const clavicles = useMemo(() => restClavicles(root, gltf.animations), [root, gltf]);
  const blend = useRef({ walk: 0, run: 0 });
  useFrame((_, dt) => {
    const signed = speedOf?.() ?? 0;
    const back = signed < 0;
    const v = Math.abs(signed);
    const { idle, walk, run } = acts.current;
    // Standing -> walking (about 1.4 m/s) -> jogging (from about 3 m/s, when there's a jog clip).
    // A body with only a walk clip (street extras) always walks.
    const wantWalk = idle ? Math.min(1, v / 1.2) : 1;
    const wantRun = run ? Math.min(1, Math.max(0, (v - 2.4) / 1.6)) : 0;
    const k = 1 - Math.exp(-8 * dt);
    blend.current.walk += (wantWalk - blend.current.walk) * k;
    blend.current.run += (wantRun - blend.current.run) * k;
    const w = blend.current.walk;
    const r = blend.current.run;
    if (idle) idle.setEffectiveWeight(1 - w);
    if (walk) {
      walk.setEffectiveWeight(w * (1 - r));
      walk.setEffectiveTimeScale((back ? -1 : 1) * Math.max(0.6, Math.min(1.8, v / 1.4 || 1)));
    }
    if (run) {
      run.setEffectiveWeight(w * r);
      run.setEffectiveTimeScale(Math.max(0.7, Math.min(1.6, v / 3.6 || 1)));
    }
    mixer.update(Math.min(dt, 0.05));
    // Some walk clips (Marcus, Danny, the contractor) shrug the collarbones up by about 30 degrees: hunched, squashed
    // shoulders while walking, fine standing. Hold the collarbones at their standing pose; the arms still swing.
    for (const c of clavicles) c.bone.quaternion.slerp(c.rest, w);
    // Keep the soles on the floor whichever clip is playing (the walk clips float 1-5 cm, the idles sink 3 cm).
    root.position.y = ground.base + ground.idle * (1 - w) + ground.walk * w * (1 - r) + ground.run * w * r;
    relaxArms(root, arms);
  });
  return <primitive object={root} />;
}

/**
 * The body was stood on the floor in its bind pose. Each clip moves the hips, so the feet end up a few centimetres
 * into the floor (idle) or above it (walk: the lowest foot of the cycle never quite lands). For each clip, sample the
 * cycle, find the lowest the feet get, and return the lift that puts that on the floor. Foot bones, not the skinned
 * mesh, so it's cheap; the sole's distance below the ankle is the same in every pose.
 */
function clipGround(root: THREE.Object3D, clips: THREE.AnimationClip[]) {
  const base = root.position.y;
  const out = { base, idle: 0, walk: 0, run: 0 };
  const feet: THREE.Object3D[] = [];
  root.traverse((o) => {
    if ((o as THREE.Bone).isBone && /^(mixamorig:?)?(left|right)(foot|toebase)$/i.test(o.name)) feet.push(o);
  });
  if (!feet.length || !clips.length) return out;
  const v = new THREE.Vector3();
  const lowest = () => {
    root.updateMatrixWorld(true);
    let lo = Infinity;
    for (const f of feet) lo = Math.min(lo, f.getWorldPosition(v).y);
    return lo;
  };
  const rest = lowest();
  const tmp = new THREE.AnimationMixer(root);
  for (const key of ["idle", "walk", "run"] as const) {
    const clip = clips.find((a) => a.name.toLowerCase().includes(key));
    if (!clip || clip.duration <= 0) continue;
    tmp.stopAllAction();
    tmp.clipAction(clip).reset().play();
    let lo = Infinity;
    for (let i = 0; i < 16; i++) {
      tmp.setTime((clip.duration * i) / 16);
      lo = Math.min(lo, lowest());
    }
    // Ignore anything implausible (a clip that kneels or jumps): grounding is for small drifts.
    const lift = rest - lo;
    if (Number.isFinite(lift) && Math.abs(lift) < 0.15) out[key] = lift;
  }
  tmp.stopAllAction();
  tmp.uncacheRoot(root);
  root.updateMatrixWorld(true);
  return out;
}

/** Each collarbone's average rotation over the idle clip (it barely moves there), to hold it at while walking. */
function restClavicles(root: THREE.Object3D, clips: THREE.AnimationClip[]) {
  const idle = clips.find((a) => a.name.toLowerCase().includes("idle"));
  const out: { bone: THREE.Bone; rest: THREE.Quaternion }[] = [];
  if (!idle) return out;
  root.traverse((o) => {
    const bone = o as THREE.Bone;
    if (!bone.isBone || !/^(mixamorig:?)?(left|right)shoulder$/i.test(bone.name)) return;
    const track = idle.tracks.find((t) => t.name === `${bone.name}.quaternion`);
    if (!track || track.values.length < 4) return;
    const v = track.values;
    const sum = new THREE.Vector4();
    const first = new THREE.Vector4(v[0], v[1], v[2], v[3]);
    for (let i = 0; i + 3 < v.length; i += 4) {
      const q = new THREE.Vector4(v[i], v[i + 1], v[i + 2], v[i + 3]);
      if (q.dot(first) < 0) q.negate();
      sum.add(q);
    }
    if (sum.lengthSq() < 1e-8) return;
    sum.normalize();
    out.push({ bone, rest: new THREE.Quaternion(sum.x, sum.y, sum.z, sum.w) });
  });
  return out;
}

/**
 * The generator builds every body in an A-pose and the stock clips keep that spread, so arms float out from the hips
 * like a gunslinger. After the clips play, pull each arm segment in toward the body's side line: only the sideways part
 * of its direction shrinks, so walk and jog swing (forward/back) is untouched. Axis-free: works on any of these rigs.
 */
type Seg = { bone: THREE.Bone; child: THREE.Bone; keep: number; side: number; palm?: { hand: THREE.Bone; n: THREE.Vector3 } };

// How much of the sideways spread to keep (0 = glued to the side seam, 1 = as animated), and the least it may keep
// so hands clear the hips.
const UPPER_KEEP = 0.3;
const FORE_KEEP = 0.45;
const MIN_OUT = 0.1;

function findArms(root: THREE.Object3D): Seg[] {
  const by = new Map<string, THREE.Bone>();
  root.traverse((o) => {
    if ((o as THREE.Bone).isBone) by.set(o.name.replace(/^mixamorig:?/i, "").toLowerCase(), o as THREE.Bone);
  });
  const segs: Seg[] = [];
  for (const [side, s] of [["left", 1], ["right", -1]] as const) {
    const arm = by.get(`${side}arm`);
    const fore = by.get(`${side}forearm`);
    const hand = by.get(`${side}hand`);
    if (arm && fore) segs.push({ bone: arm, child: fore, keep: UPPER_KEEP, side: s });
    if (fore && hand) segs.push({ bone: fore, child: hand, keep: FORE_KEEP, side: s, palm: palmOf(root, hand) });
  }
  return segs;
}

/**
 * No finger bones on these rigs, so the hand's shape is baked into the mesh: an open, flat hand. Find that flat plane
 * once (the axis the hand's vertices vary least along, in the hand bone's own space) so the forearm can be turned
 * until the hand lies flat against the thigh instead of showing its palm to the room.
 */
function palmOf(root: THREE.Object3D, hand: THREE.Bone) {
  const pts: THREE.Vector3[] = [];
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || pts.length) return;
    const bi = m.skeleton.bones.indexOf(hand);
    if (bi < 0) return;
    const pos = m.geometry.getAttribute("position");
    const si = m.geometry.getAttribute("skinIndex");
    const sw = m.geometry.getAttribute("skinWeight");
    if (!pos || !si || !sw) return;
    const toBone = new THREE.Matrix4().multiplyMatrices(m.skeleton.boneInverses[bi], m.bindMatrix);
    for (let i = 0; i < pos.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === bi) w += sw.getComponent(i, k);
      if (w > 0.6) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(toBone));
    }
  });
  if (pts.length < 20) return undefined;
  const c = new THREE.Vector3();
  for (const p of pts) c.add(p);
  c.divideScalar(pts.length);
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) {
    const d = [p.x - c.x, p.y - c.y, p.z - c.z];
    for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) C[r * 3 + q] += d[r] * d[q];
  }
  const mul = (v: THREE.Vector3) => new THREE.Vector3(C[0] * v.x + C[1] * v.y + C[2] * v.z, C[3] * v.x + C[4] * v.y + C[5] * v.z, C[6] * v.x + C[7] * v.y + C[8] * v.z);
  const power = (v: THREE.Vector3, minus?: THREE.Vector3) => {
    for (let i = 0; i < 40; i++) {
      if (minus) v.addScaledVector(minus, -v.dot(minus));
      v = mul(v).normalize();
    }
    if (minus) v.addScaledVector(minus, -v.dot(minus)).normalize();
    return v;
  };
  const e1 = power(new THREE.Vector3(1, 0.3, 0.2).normalize());
  const e2 = power(new THREE.Vector3(0.2, 1, 0.3).normalize(), e1);
  return { hand, n: new THREE.Vector3().crossVectors(e1, e2).normalize() };
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _cur = new THREE.Vector3();
const _tgt = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _wq = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _inv = new THREE.Matrix4();

function relaxArms(root: THREE.Object3D, segs: Seg[]) {
  if (!segs.length) return;
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();
  for (const g of segs) {
    // Re-read positions each segment: fixing the upper arm moves the forearm.
    g.bone.updateMatrixWorld(true);
    g.bone.getWorldPosition(_a);
    g.child.getWorldPosition(_b);
    _cur.subVectors(_b, _a).normalize();
    // Into the body's own frame (x = sideways, y = up, z = facing).
    _tgt.copy(_cur).transformDirection(_inv);
    const out = _tgt.x * g.side; // outward spread, positive away from the body
    if (out <= MIN_OUT) continue;
    _tgt.x = g.side * Math.max(MIN_OUT, out * g.keep);
    _tgt.transformDirection(root.matrixWorld);
    _q.setFromUnitVectors(_cur, _tgt);
    g.bone.getWorldQuaternion(_wq);
    _wq.premultiply(_q);
    (g.bone.parent ?? root).getWorldQuaternion(_pq);
    g.bone.quaternion.copy(_pq.invert().multiply(_wq));
    if (g.palm) turnPalm(root, g);
  }
}

const _n = new THREE.Vector3();
const _ax = new THREE.Vector3();
const _side = new THREE.Vector3();
const _hq = new THREE.Quaternion();
const PALM_MAX = (85 * Math.PI) / 180;

// Twist the forearm about its own length so the hand's flat plane faces sideways (toward the thigh). The plane has no
// front or back we can tell from vertices alone, so take whichever side is the shorter turn.
function turnPalm(root: THREE.Object3D, g: Seg) {
  const palm = g.palm!;
  g.bone.updateMatrixWorld(true);
  g.bone.getWorldPosition(_a);
  g.child.getWorldPosition(_b);
  _ax.subVectors(_b, _a).normalize();
  palm.hand.getWorldQuaternion(_hq);
  _n.copy(palm.n).applyQuaternion(_hq);
  _side.set(1, 0, 0).transformDirection(root.matrixWorld);
  // Both onto the plane across the forearm.
  _n.addScaledVector(_ax, -_n.dot(_ax));
  _side.addScaledVector(_ax, -_side.dot(_ax));
  if (_n.lengthSq() < 1e-6 || _side.lengthSq() < 1e-6) return;
  _n.normalize();
  _side.normalize();
  if (_n.dot(_side) < 0) _side.negate();
  let ang = Math.acos(Math.min(1, Math.max(-1, _n.dot(_side))));
  if (_tgt.crossVectors(_n, _side).dot(_ax) < 0) ang = -ang;
  ang = Math.max(-PALM_MAX, Math.min(PALM_MAX, ang));
  _q.setFromAxisAngle(_ax, ang);
  g.bone.getWorldQuaternion(_wq);
  _wq.premultiply(_q);
  (g.bone.parent ?? root).getWorldQuaternion(_pq);
  g.bone.quaternion.copy(_pq.invert().multiply(_wq));
}

/**
 * Loads every character the scene may show and compiles their shaders and uploads their textures up front, off
 * screen. Without this, each person's first appearance (a beat starting, walking into a room) paid for a download,
 * a texture upload and a shader compile in the middle of play: a visible hitch, and a stand-in body popping into
 * the real one.
 */
export function CharacterWarmup({ urls }: { urls: string[] }) {
  const { gl, scene, camera } = useThree();
  const key = urls.join("|");
  useEffect(() => {
    let cancelled = false;
    const list = key.split("|").filter(Boolean);
    Promise.allSettled(list.map((u) => loadGLTF(u))).then(async (results) => {
      if (cancelled) return;
      const group = new THREE.Group();
      for (const r of results) {
        if (r.status !== "fulfilled") continue;
        const c = clone(r.value.scene);
        c.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.castShadow = true;
          for (const mat of ([] as THREE.Material[]).concat(m.material)) {
            for (const v of Object.values(mat)) if ((v as THREE.Texture)?.isTexture) gl.initTexture(v as THREE.Texture);
          }
        });
        group.add(c);
      }
      try {
        // Same light counts as play uses, or the warm-up compiles shaders nobody draws with.
        keepLights(scene);
        await compileForPlay(gl, group, camera, scene);
      } catch {
        /* a warm-up is a nicety; the real render compiles anyway */
      }
    });
    return () => {
      cancelled = true;
    };
  }, [gl, scene, camera, key]);
  return null;
}
