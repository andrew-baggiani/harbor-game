import { Suspense, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { useGLTFOnce } from "@/game/models";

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
  const mixer = useMemo(() => new THREE.AnimationMixer(root), [root]);
  const acts = useRef<{ idle?: THREE.AnimationAction; walk?: THREE.AnimationAction }>({});
  useEffect(() => {
    const find = (n: string) => gltf.animations.find((a) => a.name.toLowerCase().includes(n));
    const idle = find("idle");
    const walk = find("walk");
    acts.current = { idle: idle ? mixer.clipAction(idle).play() : undefined, walk: walk ? mixer.clipAction(walk).play() : undefined };
    if (acts.current.walk) acts.current.walk.setEffectiveWeight(0);
    // Different people shouldn't breathe in step.
    mixer.setTime(Math.random() * 3);
    return () => {
      mixer.stopAllAction();
    };
  }, [gltf, mixer]);
  const blend = useRef(0);
  useFrame((_, dt) => {
    const v = speedOf?.() ?? 0;
    // 0 standing, 1 walking (about 1.4 m/s); the walk plays faster when they hurry.
    const want = Math.min(1, v / 1.2);
    blend.current += (want - blend.current) * (1 - Math.exp(-8 * dt));
    const { idle, walk } = acts.current;
    if (idle) idle.setEffectiveWeight(1 - blend.current);
    if (walk) {
      walk.setEffectiveWeight(blend.current);
      walk.setEffectiveTimeScale(Math.max(0.6, Math.min(1.8, v / 1.4 || 1)));
    }
    mixer.update(Math.min(dt, 0.05));
  });
  return <primitive object={root} />;
}
