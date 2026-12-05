/**
 * The night desk, in WebGL: Kenney's Furniture Kit (CC0, public/assets/site/desk) lit like floor 14 after hours.
 * A warm desk lamp, the cool light of an unlocked screen, the city through the window, and a badge someone left
 * behind. Loaded only after first paint, only when the section is near the screen, and never for reduced motion
 * or low-power devices (the WebP still is shown instead). Renders only while on screen.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export type DeskHandle = { dispose: () => void };

const KIT = "/assets/site/desk/night-desk-kit.glb";

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** An unlocked inbox, nobody at the desk. */
function screenTex() {
  return canvasTex(512, 384, (g) => {
    g.fillStyle = "#0f131c";
    g.fillRect(0, 0, 512, 384);
    g.fillStyle = "#171c28";
    g.fillRect(0, 0, 120, 384);
    g.fillStyle = "#8b2cf5";
    g.fillRect(14, 18, 92, 22);
    g.fillStyle = "#2a3142";
    for (let i = 0; i < 6; i++) g.fillRect(14, 60 + i * 26, 70 + ((i * 37) % 22), 10);
    g.fillStyle = "#1c2230";
    g.fillRect(132, 14, 366, 30);
    g.fillStyle = "#cfd3dc";
    g.font = "600 15px sans-serif";
    g.fillText("Inbox", 144, 35);
    for (let i = 0; i < 8; i++) {
      const y = 58 + i * 39;
      g.fillStyle = i === 0 ? "#232a3b" : "#141925";
      g.fillRect(132, y, 366, 33);
      g.fillStyle = i < 2 ? "#e8eaf0" : "#6d7486";
      g.fillRect(144, y + 8, 90 + ((i * 53) % 60), 7);
      g.fillStyle = "#4a5163";
      g.fillRect(144, y + 20, 200 + ((i * 29) % 90), 5);
      if (i === 0) {
        g.fillStyle = "#19f5a5";
        g.beginPath();
        g.arc(486, y + 16, 4, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
}

function badgeTex() {
  return canvasTex(160, 256, (g) => {
    g.fillStyle = "#f4f1ea";
    g.fillRect(0, 0, 160, 256);
    g.fillStyle = "#8b2cf5";
    g.fillRect(0, 0, 160, 54);
    g.fillStyle = "#ffffff";
    g.font = "700 20px sans-serif";
    g.fillText("FLOOR 14", 16, 36);
    g.fillStyle = "#c9c3b5";
    g.fillRect(16, 72, 56, 66);
    g.fillStyle = "#3a3f4c";
    g.fillRect(84, 80, 60, 9);
    g.fillRect(84, 98, 44, 7);
    g.fillStyle = "#7b8090";
    for (let i = 0; i < 18; i++) g.fillRect(16 + i * 7, 196, i % 3 ? 3 : 5, 40);
  });
}

/** The building across the street: a dark facade with a deterministic scatter of lit windows. */
function cityTex() {
  return canvasTex(1024, 512, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 512);
    sky.addColorStop(0, "#0b0e18");
    sky.addColorStop(1, "#1a1430");
    g.fillStyle = sky;
    g.fillRect(0, 0, 1024, 512);
    let s = 7;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let b = 0; b < 9; b++) {
      const x = b * 118 + r() * 30;
      const top = 60 + r() * 160;
      g.fillStyle = b % 2 ? "#0d1019" : "#10131e";
      g.fillRect(x, top, 104, 512 - top);
      for (let wy = top + 14; wy < 500; wy += 18)
        for (let wx = x + 8; wx < x + 96; wx += 14) {
          const v = r();
          if (v < 0.22) {
            g.fillStyle = v < 0.05 ? "rgba(150,190,255,0.75)" : "rgba(240,205,140,0.8)";
            g.fillRect(wx, wy, 7, 9);
          }
        }
    }
  });
}

export async function mountNightDesk(
  host: HTMLElement,
  opts: { onBadge: (x: number, y: number) => void; onReady: () => void },
): Promise<DeskHandle> {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const cv = renderer.domElement;
  cv.setAttribute("aria-hidden", "true");
  cv.className = "desk-canvas";
  host.appendChild(cv);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#0b0d14");
  scene.fog = new THREE.Fog("#0b0d14", 2.2, 4.2);
  const cam = new THREE.PerspectiveCamera(28, 4 / 3, 0.05, 20);

  // Room: floor, back wall with a window onto the city.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshStandardMaterial({ color: "#1a1d26", roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(8, 3), new THREE.MeshStandardMaterial({ color: "#151823", roughness: 1 }));
  wall.position.set(0.36, 1.5, -0.75);
  scene.add(wall);
  const city = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.0), new THREE.MeshBasicMaterial({ map: cityTex(), toneMapped: false }));
  city.position.set(0.4, 0.98, -0.74);
  scene.add(city);
  const mullion = new THREE.MeshStandardMaterial({ color: "#0a0c12", roughness: 0.6 });
  for (const x of [-0.7, -0.15, 0.4, 0.95, 1.5]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.04, 0.02), mullion);
    m.position.set(x, 0.98, -0.73);
    scene.add(m);
  }
  const sill = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.04, 0.06), mullion);
  sill.position.set(0.4, 0.47, -0.72);
  scene.add(sill);

  // Lights: low cool fill, the lamp, the screen, a violet rim from the corridor.
  scene.add(new THREE.HemisphereLight("#33406a", "#0b0d14", 0.55));
  const lamp = new THREE.PointLight("#ffc98a", 2.4, 2.2, 1.6);
  lamp.position.set(0.08, 0.66, -0.22);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(512, 512);
  lamp.shadow.bias = -0.002;
  scene.add(lamp);
  const glow = new THREE.PointLight("#8fb2ff", 0.6, 1.2, 1.8);
  glow.position.set(0.36, 0.56, 0.05);
  scene.add(glow);
  const rim = new THREE.DirectionalLight("#a45cff", 0.9);
  rim.position.set(1.6, 1.2, -0.4);
  scene.add(rim);

  const gltf = await new GLTFLoader().loadAsync(KIT);
  const kit: Record<string, THREE.Object3D> = {};
  for (const c of [...gltf.scene.children]) kit[c.name] = c;
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat && "roughness" in mat) {
        mat.roughness = 0.7;
        mat.metalness = /metal/i.test(mat.name) ? 0.35 : 0.05;
        // Night grade: the kit's daylight colours pulled down and cooled a little.
        mat.color.multiplyScalar(/lamp/i.test(mat.name) ? 1 : mat.name === "metal" ? 0.4 : 0.62);
        if (/lamp/i.test(mat.name)) {
          mat.color.set("#e9c48f");
          mat.emissive = new THREE.Color("#ffb45e");
          mat.emissiveIntensity = 0.55;
        }
      }
    }
  });
  const put = (name: string, x: number, y: number, z: number, ry = 0, s = 1) => {
    const o = kit[name];
    if (!o) return;
    o.position.set(x, y, z);
    o.rotation.set(0, ry, 0);
    o.scale.setScalar(s);
    scene.add(o);
  };
  const TOP = 0.384;
  put("desk", 0, 0, 0);
  put("computerScreen", 0.165, TOP, -0.2);
  put("computerKeyboard", 0.25, TOP, 0.08, 0.04, 0.82);
  put("lampSquareTable", 0.02, TOP, -0.2, 0.3);
  put("books", 0.56, TOP, -0.22, -0.2);
  put("plantSmall1", 0.64, TOP, 0.0, 0, 0.5);
  put("chairDesk", -0.2, 0, 0.3, Math.PI * 0.62);

  // The unlocked screen.
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.2), new THREE.MeshBasicMaterial({ map: screenTex(), toneMapped: false }));
  screen.position.set(0.165 + 0.1965, TOP + 0.172, -0.2 + 0.002);
  scene.add(screen);

  // The badge someone left behind, with its lanyard trailing over the desk.
  const badge = new THREE.Mesh(
    new THREE.BoxGeometry(0.054, 0.002, 0.086),
    [
      new THREE.MeshStandardMaterial({ color: "#d9d4c8" }),
      new THREE.MeshStandardMaterial({ color: "#d9d4c8" }),
      new THREE.MeshStandardMaterial({ map: badgeTex(), roughness: 0.4 }),
      new THREE.MeshStandardMaterial({ color: "#d9d4c8" }),
      new THREE.MeshStandardMaterial({ color: "#d9d4c8" }),
      new THREE.MeshStandardMaterial({ color: "#d9d4c8" }),
    ],
  );
  badge.position.set(0.6, TOP + 0.0015, 0.12);
  badge.rotation.y = -0.45;
  badge.castShadow = true;
  scene.add(badge);
  const strap = new THREE.CatmullRomCurve3(
    [
      [0.585, 0.12],
      [0.55, 0.06],
      [0.49, 0.05],
      [0.47, 0.1],
      [0.5, 0.15],
      [0.57, 0.155],
    ].map(([x, z]) => new THREE.Vector3(x!, TOP + 0.003, z!)),
  );
  const lanyard = new THREE.Mesh(new THREE.TubeGeometry(strap, 40, 0.0035, 6), new THREE.MeshStandardMaterial({ color: "#8b2cf5", roughness: 0.6 }));
  scene.add(lanyard);

  // Camera: seated height, a step back from the desk. Pointer adds a little parallax.
  const base = new THREE.Vector3(0.64, 0.9, 1.42);
  const look = new THREE.Vector3(0.38, 0.5, -0.15);
  let px = 0;
  let py = 0;
  let tx = 0;
  let ty = 0;
  const onMove = (e: PointerEvent) => {
    const r = host.getBoundingClientRect();
    tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
    ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
  };
  host.addEventListener("pointermove", onMove, { passive: true });
  host.addEventListener("pointerleave", () => ((tx = 0), (ty = 0)), { passive: true });

  const size = () => {
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    // Narrow frames step back so the whole desk stays in.
    cam.fov = cam.aspect < 1.2 ? 34 : 28;
    cam.updateProjectionMatrix();
  };
  size();
  const ro = new ResizeObserver(size);
  ro.observe(host);

  const v = new THREE.Vector3();
  let raf = 0;
  let visible = true;
  let first = true;
  const t0 = performance.now();
  const frame = () => {
    raf = 0;
    const t = (performance.now() - t0) / 1000;
    px += (tx - px) * 0.06;
    py += (ty - py) * 0.06;
    cam.position.set(base.x + px * 0.12 + Math.sin(t * 0.25) * 0.02, base.y - py * 0.05, base.z);
    cam.lookAt(look);
    lamp.intensity = 2.4 + Math.sin(t * 7.3) * 0.015;
    renderer.render(scene, cam);
    v.copy(badge.position).project(cam);
    opts.onBadge((v.x * 0.5 + 0.5) * 100, (-v.y * 0.5 + 0.5) * 100);
    if (first) {
      first = false;
      opts.onReady();
    }
    if (visible) raf = requestAnimationFrame(frame);
  };
  const io = new IntersectionObserver(([e]) => {
    visible = !!e?.isIntersecting;
    if (visible && !raf) raf = requestAnimationFrame(frame);
  });
  io.observe(host);
  raf = requestAnimationFrame(frame);

  return {
    dispose() {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      host.removeEventListener("pointermove", onMove);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mt of mats) {
            (mt as THREE.MeshStandardMaterial).map?.dispose();
            mt.dispose();
          }
        }
      });
      renderer.dispose();
      cv.remove();
    },
  };
}
