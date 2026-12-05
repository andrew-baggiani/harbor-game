import { saveMonday, startMondaySaves } from "@/game/mondaySave";
import { PlaybookRecap } from "@/game/PlaybookNote";
import { ChangeCharacter } from "@/game/PlayerPicker";
import { watchAway } from "@/game/save";
import { walker } from "@/game/layout";
import { PerfDriver, PerfOverlay, usePerf, useQuality } from "@/game/perf";
import { CharacterWarmup } from "@/game/genchar";
import { ambientUrls } from "@/game/floorlife";
import { MONDAY_CAST_URLS } from "@/game/cast";
import { readPlayer } from "@/game/players";
import { Suspense, useEffect, useRef, useState } from "react";
import { MONDAY_FINDS, MONDAY_TOYS } from "@/content/week/play";
import { presses as mondayPresses, useMondayPlay } from "@/game/mondayPlay";
import { FindProp, Papers, Puff, ToyDots } from "@/game/weekplay/Scene";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useProgress } from "@react-three/drei";
import {
  EffectComposer,
  Bloom,
  Vignette,
  ToneMapping,
  SMAA,
  BrightnessContrast,
  HueSaturation,
} from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import { Marker, People, Rain, Rig, Sky, Trail, cineVignette } from "@/game/draw";
import { HarborWorld } from "@/game/scenery";
import { DeskScreen } from "@/game/mail/DeskScreen";
import { missedSigns, nightLog } from "@/game/fallout";
import { focusActive } from "@/game/focus";
import { Key, TitleScreen } from "@/game/TitleScreen";
import { blip, caption, say, stopVoices, unlockAudio } from "@/game/audio";
import { nightPath, reportLines, scoreOf } from "@/game/story";
import { exportRecord } from "@/game/records";
import { cameraFollows, markerNow, skipTarget, skipWalk, toggleCameraFollow, useSpot } from "@/game/sim";
import { PokeGlow } from "@/game/pokeglow";
import { RewindOverlay } from "@/game/rewind";
import { MondayType } from "@/game/mondaytype";
import { slotBusy } from "@/game/cards";
import { keys, useHarbor, world, fleet } from "@/game/state";
import { ShareButton } from "@/components/share-button";
import { OrgBoard } from "@/game/OrgBoard";
import { checkLearner } from "@/game/telemetry";
import { beatInCut, isExpress, setCut, type Cut } from "@/game/cut";
import { AfterHoursWorld } from "@/game/afterhours/World";
import { AfterHoursHud, AfterHoursOffer } from "@/game/afterhours/Hud";
import { afterHoursActive, closePanel, openMenu, panelKeys, resetAfterHours, useAfterHours } from "@/game/afterhours/store";

function LoadBar() {
  const { active, progress } = useProgress();
  if (!active && progress >= 100) return null;
  const width = Math.max(6, Math.min(100, progress));
  return (
    <div className="pointer-events-none absolute right-6 bottom-6 z-40 w-56">
      <p className="mb-1.5 text-right font-game text-xs tracking-[0.2em] text-[#a8a59c] uppercase">
        Loading the waterfront
      </p>
      <div className="h-1 w-full overflow-hidden bg-[#1a1c20]">
        <div className="h-full bg-[#c4a574]" style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

export function Harbor({
  callsign,
  onDone,
  cut = "full",
}: {
  callsign: string;
  onDone: (score: number, clean: boolean) => void;
  /** "express": Monday Express, five of Monday's beats (src/game/cut.ts). Set before the story resets. */
  cut?: Cut;
}) {
  setCut(cut);
  const quality = useQuality();
  const lookDrag = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => stopVoices, []);
  useEffect(() => {
    useHarbor.getState().reset();
    useMondayPlay.getState().reset();
    resetAfterHours();
    const down = (event: KeyboardEvent) => {
      if (event.repeat && (event.code.startsWith("Digit") || event.code.startsWith("Numpad")))
        return;
      // Holding Space or Enter mustn't skip through a conversation the press just opened.
      if (
        event.repeat &&
        (event.code === "Space" || event.code === "Enter" || event.code === "KeyE")
      ) {
        event.preventDefault();
        return;
      }
      press(event.code, true);
      if (
        [
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "Space",
          "KeyW",
          "KeyA",
          "KeyS",
          "KeyD",
          "Enter",
        ].includes(event.code)
      )
        event.preventDefault();
    };
    const up = (event: KeyboardEvent) => press(event.code, false);
    const blur = () => {
      heldKeys.clear();
      syncKeys();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  return (
    <div
      className="relative h-dvh w-full select-none overflow-hidden bg-[#07090e] text-[#f4f0e6]"
      style={{ touchAction: "none", userSelect: "none", WebkitUserSelect: "none" }}
      tabIndex={0}
      onPointerDown={(event) => {
        event.currentTarget.focus();
      }}
    >
      <Canvas
        className="h-full w-full"
        dpr={[1, 1.5]}
        frameloop="demand"
        shadows={{ type: THREE.PCFShadowMap }}
        camera={{ fov: 46, near: 0.12, far: 480, position: [0, 2.6, 10] }}
        gl={{
          antialias: true,
          powerPreference: "high-performance",
          stencil: false,
          preserveDrawingBuffer: true,
        }}
        onCreated={({ gl }) => {
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.toneMapping = THREE.NoToneMapping; // the effect chain tone-maps (see ToneFallback)
          gl.shadowMap.enabled = true;
          gl.setClearColor("#07090e");
        }}
        onPointerDown={() => unlockAudio()}
      >
        <fog attach="fog" args={["#121820", 16, 92]} />
        <hemisphereLight args={["#8aa0b8", "#1a1814", 0.15]} />
        <MoonShadow />
        <directionalLight position={[-30, 18, -20]} intensity={0.08} color="#ffc49a" />
        <directionalLight position={[6, 10, 34]} intensity={0.42} color="#b7c9dc" />
        <Sky />
        <Suspense fallback={null}>
          <HarborWorld />
        </Suspense>
        <People />
        <Marker />
        <PokeGlow at={useSpot} />
        <MondayType />
        <MondayFinds />
        <AfterHoursWorld />
        <Trail />
        <Rain />
        <Rig />
        <PerfDriver />
        <CharacterWarmup urls={[...MONDAY_CAST_URLS, ...ambientUrls(), readPlayer()?.url ?? ""]} />
        <ToneFallback />
        <MondayIdle />
        <MondayKeep />
        {quality.effects && (
          <EffectComposer enableNormalPass={false} multisampling={0}>
            <Bloom intensity={0.22} luminanceThreshold={0.78} luminanceSmoothing={0.2} mipmapBlur />
            <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
            <BrightnessContrast brightness={0.01} contrast={0.05} />
            <HueSaturation saturation={0} />
            <Vignette ref={cineVignette as never} offset={0.28} darkness={0.28} />
            <SMAA />
          </EffectComposer>
        )}
      </Canvas>
      <PerfOverlay />
      <LoadBar />
      <DeskScreen />
      <div
        className="absolute inset-0 z-10"
        onPointerDown={(event) => {
          unlockAudio();
          const target = event.target as HTMLElement;
          if (target.closest("button, a, input, textarea, [data-touch]")) return;
          const coarse =
            window.matchMedia("(pointer: coarse)").matches ||
            window.matchMedia("(hover: none)").matches;
          if (coarse && event.clientX < window.innerWidth * 0.42) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          lookDrag.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerMove={(event) => {
          if (!lookDrag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
          world.lookX += (event.clientX - lookDrag.current.x) * 0.0034;
          world.lookY += (event.clientY - lookDrag.current.y) * 0.0026;
          lookDrag.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerUp={() => {
          lookDrag.current = null;
        }}
        onPointerCancel={() => {
          lookDrag.current = null;
        }}
      >
        <Hud callsign={callsign} onDone={onDone} />
      </div>
    </div>
  );
}

const heldKeys = new Set<string>();

function syncKeys() {
  const has = (...codes: string[]) => codes.some((code) => heldKeys.has(code));
  keys.w = has("KeyW", "ArrowUp", "Numpad8");
  keys.a = has("KeyA", "ArrowLeft", "Numpad4");
  keys.s = has("KeyS", "ArrowDown", "Numpad2");
  keys.d = has("KeyD", "ArrowRight", "Numpad6");
  keys.left = has("KeyJ", "KeyQ");
  keys.right = has("KeyL");
  keys.up = has("KeyI");
  keys.down = has("KeyK");
  keys.run = has("ShiftLeft", "ShiftRight");
}

function press(code: string, down: boolean) {
  if (down) heldKeys.add(code);
  else heldKeys.delete(code);
  syncKeys();
  if (!down) return;
  // After Hours (bonus): Esc opens or closes its menu and panels; number keys pick a panel's options.
  if (afterHoursActive()) {
    const ah = useAfterHours.getState();
    if (code === "Escape") {
      if (ah.panel) closePanel();
      else openMenu();
      return;
    }
    const digit = /^(Digit|Numpad)([1-9])$/.exec(code);
    if (digit && ah.panel) {
      panelKeys.pick?.(Number(digit[2]));
      return;
    }
    if (ah.panel && (code === "Space" || code === "Enter" || code === "NumpadEnter" || code === "KeyE")) {
      // One-button panels (a file, a done card) close with Space too; a choice is never made by Space.
      if (panelKeys.single) panelKeys.pick?.(1);
      return;
    }
  }
  const store = useHarbor.getState();
  if (store.talk && !code.startsWith("Shift")) {
    const count = store.talk.choices.length;
    if (code === "ArrowDown" || code === "ArrowRight" || code === "KeyS" || code === "KeyD") {
      world.choice = (world.choice + 1) % count;
      return;
    }
    if (code === "ArrowUp" || code === "ArrowLeft" || code === "KeyW" || code === "KeyA") {
      world.choice = (world.choice + count - 1) % count;
      return;
    }
    if (code === "Enter" || code === "NumpadEnter" || code === "Space") {
      const choice = store.talk.choices[world.choice];
      if (choice) {
        blip(640);
        store.choose(choice.id);
      }
      return;
    }
  }
  if (code === "KeyE" || code === "Enter" || code === "NumpadEnter" || code === "Space") {
    unlockAudio();
    const live = useHarbor.getState();
    // The title screen owns the keys until the shift starts.
    if (live.boot) return;
    if (live.talk) return;
    world.wantInteract = true;
  }
  if (code === "Escape") {
    const live = useHarbor.getState();
    if (live.talk) {
      useHarbor.setState({ talk: null });
      return;
    }
    if (!live.boot) live.setPaused(!live.paused);
  }
  if (
    storeTalk() &&
    (code === "Digit1" ||
      code === "Digit2" ||
      code === "Digit3" ||
      code === "Digit4" ||
      code === "Numpad1" ||
      code === "Numpad2" ||
      code === "Numpad3" ||
      code === "Numpad4")
  ) {
    const index = Number(code.slice(-1)) - 1;
    const talk = useHarbor.getState().talk;
    const choice = talk?.choices[index];
    if (choice) useHarbor.getState().choose(choice.id);
  }
}

function storeTalk() {
  return useHarbor.getState().talk != null;
}

function pinName(beat: string) {
  if (beat === "tower" || beat === "door") return "Harbor Tower";
  if (beat === "lobby" || beat === "down") return "Elevator";
  if (beat === "desk" || beat === "misdirect") return "Your desk";
  if (beat === "phone" || beat === "signin") return "Phone";
  if (beat === "usb") return "USB stick";
  if (beat === "updates") return "Loaner laptop";
  if (beat === "maya") return "Maya";
  if (beat === "cleandesk") return "Printer";
  if (beat === "leave") return "Front door";
  return "Next";
}

function RideFade() {
  const veil = useRef<HTMLDivElement>(null);
  const floor = useRef<HTMLParagraphElement>(null);
  const arrow = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let id = 0;
    let shown = -1;
    const tick = () => {
      // Only touch the DOM when the fade changes (a style write every frame costs a style recalc every frame).
      const fade = Math.round(world.fade * 200) / 200;
      if (veil.current && fade !== shown) {
        shown = fade;
        veil.current.style.opacity = String(fade);
        veil.current.style.visibility = fade > 0.01 ? "visible" : "hidden";
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <div
      ref={veil}
      className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black"
      style={{ opacity: 0 }}
    >
      <div className="flex items-center gap-5 font-game text-[#f4f0e6]">
        <span ref={arrow} className="text-4xl text-[#c4a574]" />
        <p ref={floor} className="min-w-[3ch] text-center text-8xl font-bold tabular-nums" />
      </div>
    </div>
  );
}

function Waypoint({ beat }: { beat: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    let id = 0;
    const last = { op: "", x: -1, y: -1, m: -1 };
    const tick = () => {
      const el = ref.current;
      if (el) {
        const spot = markerNow();
        const dist = spot ? Math.hypot(world.px - spot.x, world.py - spot.y, world.pz - spot.z) : 0;
        // Up close the gold glow on the target (and any title in the world) already says where: the pin steps aside.
        const aside = slotBusy.main || slotBusy.callout || (spot && dist < 7);
        if (!world.markerOn || aside) {
          if (last.op !== "0") el.style.opacity = last.op = "0";
        } else {
          if (last.op !== "1") el.style.opacity = last.op = "1";
          let x = world.markerSx;
          let y = world.markerSy;
          if (world.markerBehind) {
            x = 1 - x;
            y = 0.86;
          }
          x = Math.min(0.9, Math.max(0.1, x));
          y = Math.min(0.82, Math.max(0.14, y));
          // Moves with transform (no layout), and only when it moved a visible amount.
          const qx = Math.round(x * 1000);
          const qy = Math.round(y * 1000);
          if (qx !== last.x || qy !== last.y) {
            last.x = qx;
            last.y = qy;
            el.style.transform = `translate3d(${qx / 10}vw, ${qy / 10}dvh, 0)`;
          }
          const m = Math.max(0, Math.round(dist));
          if (label.current && m !== last.m) {
            last.m = m;
            label.current.textContent = `${m} m`;
          }
        }
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <div
      ref={ref}
      className="pointer-events-none absolute top-0 left-0 z-20 -translate-x-1/2 -translate-y-full text-center transition-opacity duration-300 will-change-transform"
    >
      <div className="mx-auto h-7 w-px bg-[#c4a574]" />
      <div className="mx-auto -mt-px h-1.5 w-1.5 rounded-full bg-[#c4a574]" />
      <p className="mt-1.5 text-[10px] tracking-[0.2em] text-[#c4a574]">
        {pinName(beat).toUpperCase()}
      </p>
      <p ref={label} className="font-display text-sm tabular-nums text-[#f4f0e6]" />
    </div>
  );
}

function CameraToggle() {
  const [follow, setFollow] = useState(() =>
    typeof window === "undefined" ? true : cameraFollows(),
  );
  return (
    <button
      type="button"
      className="flex min-h-12 items-center justify-between border-b border-white/10 text-left"
      onClick={() => setFollow(toggleCameraFollow())}
    >
      <span>Camera</span>
      <span className="text-sm text-[#c4a574]">{follow ? "Follows you" : "Stays put"}</span>
    </button>
  );
}

function Hud({
  callsign,
  onDone,
}: {
  callsign: string;
  onDone: (score: number, clean: boolean) => void;
}) {
  const beat = useHarbor((s) => s.beat);
  const talk = useHarbor((s) => s.talk);
  const bark = useHarbor((s) => s.bark);
  const objective = useHarbor((s) => s.objective);
  const prompt = useHarbor((s) => s.prompt);
  const paused = useHarbor((s) => s.paused);
  const boot = useHarbor((s) => s.boot);
  const hint = useHarbor((s) => s.hint);
  const minute = useHarbor((s) => s.minute);
  const report = useHarbor((s) => s.report);
  const flags = useHarbor((s) => s.flags);
  const driving = useHarbor((s) => s.driving);
  const ah = useAfterHours((s) => s.active);
  const ahPanel = useAfterHours((s) => !!s.panel);
  const coarse = useCoarse();
  const [speed, setSpeed] = useState(0);
  const [spoken, setSpoken] = useState({ who: "", text: "", note: "" });
  const [pick, setPick] = useState(0);
  useEffect(() => {
    void checkLearner();
  }, []);
  useEffect(() => {
    world.choice = 0;
    setPick(0);
  }, [talk]);
  useEffect(() => {
    const id = window.setInterval(() => {
      setPick(world.choice);
      // Same caption: hand React the same object, so the whole HUD doesn't re-render eight times a second.
      const who = caption.t > 0 ? caption.who : "";
      const text = caption.t > 0 ? caption.text : "";
      const note = caption.t > 0 ? caption.note : "";
      setSpoken((prev) => (prev.who === who && prev.text === text && prev.note === note ? prev : { who, text, note }));
    }, 120);
    return () => window.clearInterval(id);
  }, []);
  const filed = useRef(false);
  const map = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const id = window.setInterval(() => setSpeed(Math.abs(world.carSpeed)), 160);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!report || filed.current) return;
    filed.current = true;
    const scored = scoreOf(flags);
    onDone(scored.score, scored.clean);
  }, [report, flags, onDone]);

  useEffect(() => {
    let frame = 0;
    let odd = false;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      // The minimap is a small 2D canvas: 30 redraws a second is plenty and leaves the frame to the 3D.
      odd = !odd;
      if (odd) return;
      const canvas = map.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "rgba(8,10,14,0.72)";
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2);
      ctx.fill();
      const scale = 1.7;
      const cx = w / 2 - world.px * scale;
      const cz = h / 2 - world.pz * scale;
      ctx.save();
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w / 2 - 4, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = "#0c2430";
      ctx.fillRect(cx - 110 * scale, cz + 16 * scale, 220 * scale, 30 * scale);
      ctx.fillStyle = "#2a3038";
      ctx.fillRect(cx - 100 * scale, cz + 6.2 * scale, 200 * scale, 10 * scale);
      ctx.fillStyle = "#3a4450";
      ctx.fillRect(cx - 11 * scale, cz - 18 * scale, 22 * scale, 18 * scale);
      for (const car of fleet) {
        ctx.fillStyle = "rgba(216,212,200,0.7)";
        ctx.fillRect(cx + car.x * scale - 2, cz + car.z * scale - 1, 5, 3);
      }
      const spot = markerNow();
      if (spot) {
        let dx = (spot.x - world.px) * scale;
        let dy = (spot.z - world.pz) * scale;
        const mag = Math.hypot(dx, dy);
        const maxR = w / 2 - 12;
        if (mag > maxR) {
          dx = (dx / mag) * maxR;
          dy = (dy / mag) * maxR;
        }
        const pulse = 0.55 + Math.sin(performance.now() / 180) * 0.45;
        ctx.strokeStyle = `rgba(196,165,116,${0.35 + pulse * 0.4})`;
        ctx.beginPath();
        ctx.moveTo(w / 2, h / 2);
        ctx.lineTo(w / 2 + dx, h / 2 + dy);
        ctx.stroke();
        ctx.fillStyle = "#f4f0e6";
        ctx.beginPath();
        ctx.arc(w / 2 + dx, h / 2 + dy, 3.2 + pulse * 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#c4a574";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(w / 2 + dx, h / 2 + dy, 7 + pulse * 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.translate(w / 2, h / 2);
      ctx.rotate(-world.camYaw + Math.PI / 2);
      ctx.fillStyle = "#f4f0e6";
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(5, 6);
      ctx.lineTo(-5, 6);
      ctx.fill();
      ctx.restore();
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  const clock = hhmm(minute);
  const scored = scoreOf(flags);
  const lines = reportLines(flags);
  const steps = (
    [
      ["Door", flags.door, "door"],
      ["Mail", flags.mail, "mail"],
      ["Send", flags.misdirect, "misdirect"],
      ["Phone", flags.phone, "phone"],
      ["Sign-in", flags.signin, "signin"],
      ["USB", flags.usb, "usb"],
      ["Updates", flags.updates, "updates"],
      ["Wire", flags.wire, "maya"],
      ["Desk", flags.cleandesk, "cleandesk"],
    ] as const
  )
    .filter(([, , b]) => beatInCut(b))
    .map(([name, done]) => [name, done] as const);
  const dayName = isExpress() ? "Monday Express" : "Monday";

  if (boot) return <TitleScreen />;

  return (
    <>
      {/* A soft scrim under the top HUD keeps it readable over bright ceilings and signage. */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-[#07090e]/75 via-[#07090e]/30 to-transparent transition-opacity duration-500 ${report ? "opacity-0" : ""}`}
      />
      <div
        className={`pointer-events-none absolute left-4 top-4 w-[min(23rem,calc(100%-6.5rem))] transition-opacity duration-500 md:left-6 md:top-6 ${report ? "opacity-0" : ""}`}
      >
        <div className="flex items-baseline justify-between gap-3">
          <p className="font-game text-[11px] tracking-[0.26em] text-[#c4a574] uppercase">
            {dayName} <span className="text-[#c4a574]/50">·</span> {callsign || "Harbor"}
          </p>
          <p className="font-game text-sm tracking-[0.08em] tabular-nums text-[#d9d4c8]">{clock}</p>
        </div>
        <p className="mt-1.5 font-game text-2xl leading-tight font-semibold text-balance text-[#f4f0e6] [text-shadow:0_1px_12px_rgba(0,0,0,0.55)] md:text-[1.8rem]">
          {objective}
        </p>
        <ol className="mt-3 flex gap-1.5 sm:gap-2.5" aria-label="Tonight's decisions">
          {steps.map(([name, done], i) => {
            const current = !done && steps.findIndex(([, d]) => !d) === i;
            return (
              <li
                key={name}
                className={`flex-1 font-game text-[10px] whitespace-nowrap tracking-[0.12em] uppercase sm:flex-none ${
                  done ? "text-[#c4a574]" : current ? "text-[#f4f0e6]" : "text-[#6e6a62]"
                }`}
              >
                <span
                  className={`block h-[2px] w-full sm:mb-1 ${
                    done ? "bg-[#c4a574]" : current ? "bg-[#f4f0e6]/70" : "bg-white/15"
                  }`}
                />
                {/* Narrow screens: just the segments. */}
                <span className="sr-only sm:not-sr-only">{name}</span>
              </li>
            );
          })}
        </ol>
        {spoken.who && !focusActive() && !talk ? (
          <div className="mt-4 max-w-md border-l-2 border-[#c4a574] bg-[#0c0d0f]/80 px-3.5 py-2.5 backdrop-blur-sm">
            <p className="font-game text-[11px] tracking-[0.2em] text-[#c4a574] uppercase">{spoken.who}</p>
            <p className="mt-1 text-sm leading-snug text-[#f4f0e6]">{spoken.text}</p>
            {spoken.note ? (
              <p data-playbook-note className="mt-2 border-t border-white/10 pt-2 text-sm leading-snug text-[#f0d29a]">
                {spoken.note}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      <Waypoint beat={beat} />
      <RideFade />
      <RewindOverlay />
      <canvas
        ref={map}
        width={180}
        height={180}
        className={
          coarse
            ? "pointer-events-none absolute bottom-40 left-5 h-16 w-16 rounded-full"
            : "pointer-events-none absolute bottom-5 left-5 h-24 w-24 rounded-full md:h-28 md:w-28"
        }
      />
      {driving && !boot ? (
        <p
          className={
            coarse
              ? "pointer-events-none absolute right-4 top-16 font-display text-3xl tabular-nums text-[#f4f0e6]"
              : "pointer-events-none absolute bottom-6 right-6 font-display text-4xl tabular-nums text-[#f4f0e6]"
          }
        >
          {Math.round(speed * 3.6)}
          <span className="ml-1 text-sm tracking-normal text-[#a8a59c]">km/h</span>
        </p>
      ) : null}
      {prompt && !talk && !boot && !ah ? (
        <div
          className={
            coarse
              ? "absolute inset-x-0 bottom-48 z-30 flex justify-center px-16"
              : "absolute inset-x-0 bottom-24 z-30 flex justify-center md:bottom-16"
          }
        >
          <button
            type="button"
            className={
              /^E\s+·/.test(prompt)
                ? "drc-poke border border-[#e8c48a] bg-[#14110c]/90 px-5 py-2.5 font-game text-2xl font-semibold tracking-wide text-[#fff4dc]"
                : "border border-[#c4a574]/50 bg-[#0c0d0f]/85 px-5 py-2.5 font-game text-2xl font-semibold tracking-wide text-[#f4f0e6]"
            }
            onClick={() => {
              unlockAudio();
              world.wantInteract = true;
            }}
          >
            <span className="flex items-center gap-3">
              {!coarse && /^E\s+·/.test(prompt) && <Key wide>Space</Key>}
              <span>{prompt.replace(/^E\s+·\s+/, "")}</span>
            </span>
          </button>
        </div>
      ) : null}
      {!boot && !report ? <FindsCount /> : null}
      {!talk && !report && !paused ? <SkipWalk beat={beat} /> : null}
      {hint && !boot && !talk && !report && !prompt ? <Keys /> : null}
      {talk ? (
        <div className="absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-[#07090e] via-[#07090e]/80 to-transparent px-4 pb-5 pt-16">
          <div className="drc-rise w-full max-w-xl border border-white/10 bg-[#0c0d0f]/92 shadow-2xl backdrop-blur">
            <div className="h-px bg-gradient-to-r from-transparent via-[#c4a574]/70 to-transparent" />
            <div className="p-5 md:p-6">
              <p className="font-game text-[11px] tracking-[0.24em] text-[#c4a574] uppercase">
                {talk.who}
                <span className="ml-2 tracking-[0.14em] text-[#a8a59c] normal-case">{talk.role}</span>
              </p>
              <p className="mt-3 font-display text-2xl leading-snug text-balance text-[#f4f0e6] md:text-[1.7rem]">
                {talk.text}
              </p>
              {talk.choices.length === 1 ? (
                // One reply isn't a choice: no numbered list, just carry on (Space, Enter, or a click).
                <button
                  type="button"
                  className="mt-4 flex min-h-12 w-full items-center gap-3 border-t border-white/10 pt-3 text-left text-[#d9d4c8] transition-colors hover:text-[#f4f0e6]"
                  onClick={() => {
                    blip(640);
                    useHarbor.getState().choose(talk.choices[0].id);
                  }}
                >
                  {!coarse && <Key wide>Space</Key>}
                  <span className="italic">“{talk.choices[0].label}”</span>
                  <span className="ml-auto font-game text-[11px] tracking-[0.2em] text-[#c4a574]">
                    CONTINUE ▸
                  </span>
                </button>
              ) : (
                <div className="mt-4 flex flex-col">
                  {talk.choices.map((choice, index) => (
                    <button
                      key={choice.id}
                      type="button"
                      className={
                        index === pick
                          ? "flex min-h-12 items-center gap-3 border-t border-[#c4a574] bg-gradient-to-r from-[#c4a574]/15 to-transparent pl-1 text-left text-[#f4f0e6] transition-colors"
                          : "flex min-h-12 items-center gap-3 border-t border-white/10 pl-1 text-left text-[#e6e1d6] transition-colors hover:bg-white/5"
                      }
                      onClick={() => {
                        blip(640);
                        useHarbor.getState().choose(choice.id);
                      }}
                      onMouseEnter={() => {
                        world.choice = index;
                        setPick(index);
                      }}
                    >
                      <span
                        className={`w-6 text-center font-game text-lg tabular-nums ${index === pick ? "text-[#e8c48a]" : "text-[#c4a574]/70"}`}
                      >
                        {index + 1}
                      </span>
                      <span>{choice.label}</span>
                    </button>
                  ))}
                  <p className="mt-3 font-game text-[10px] tracking-[0.18em] text-[#8f8b82] uppercase">
                    Tap a line · arrows and Enter also work
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
      {report && !ah ? (
        // Letterbox bars for the end shot (the camera cranes out to the tower behind the report).
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-30">
          <div className="drc-bar-top absolute inset-x-0 top-0 h-[7dvh] bg-[#05060a]" />
          <div className="drc-bar-bottom absolute inset-x-0 bottom-0 h-[7dvh] bg-[#05060a]" />
        </div>
      ) : null}
      {report && !ah ? (
        <div className="absolute inset-0 z-40 flex items-end justify-start bg-gradient-to-t from-[#07090e]/85 via-[#07090e]/55 to-[#07090e]/10 p-4 md:items-center md:bg-gradient-to-r md:from-[#07090e]/85 md:via-[#07090e]/40 md:to-transparent md:p-10">
          <div className="drc-rise w-full max-h-[70dvh] max-w-lg overflow-y-auto border border-white/10 bg-[#0c0d0f]/95 shadow-2xl backdrop-blur md:max-h-[calc(100dvh-5rem)]">
            <div className="h-px bg-gradient-to-r from-transparent via-[#c4a574]/80 to-transparent" />
            <div className="p-6 md:p-8">
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-game text-[11px] tracking-[0.28em] text-[#c4a574] uppercase">
                  {dayName} <span className="text-[#c4a574]/50">·</span> Shift filed
                </p>
                <p className="font-game text-sm tracking-[0.08em] tabular-nums text-[#a8a59c]">{clock}</p>
              </div>
              <div className="mt-3 flex items-end justify-between gap-4">
                <h2 className="font-display text-4xl leading-tight text-balance text-[#f4f0e6] md:text-5xl">
                  {scored.title}
                </h2>
                <p className="shrink-0 font-game text-6xl leading-none font-semibold tabular-nums text-[#f4f0e6]">
                  {scored.score}
                  <span className="ml-1 text-lg font-normal text-[#8f8b82]">/100</span>
                </p>
              </div>
              <div className="mt-4 h-[3px] w-full bg-white/10">
                <div
                  className="h-full bg-gradient-to-r from-[#8a6f45] to-[#e8c48a]"
                  style={{ width: `${Math.max(2, Math.min(100, scored.score))}%` }}
                />
              </div>
              <ul className="mt-5 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                {Object.entries(scored.skills).map(([skill, value]) => (
                  <li key={skill}>
                    <div className="flex items-baseline justify-between gap-3 font-game text-[11px] tracking-[0.12em] text-[#d9d4c8] uppercase">
                      <span className="truncate">{skill.replace(/[-_]+/g, " ")}</span>
                      <span className={`tabular-nums ${value >= 70 ? "text-[#c4a574]" : "text-[#e7b2a4]"}`}>{value}</span>
                    </div>
                    <div className="mt-1 h-px w-full bg-white/10">
                      <div
                        className={`h-full ${value >= 70 ? "bg-[#c4a574]" : "bg-[#e7b2a4]/80"}`}
                        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
              {nightLog.length ? (
                <div className="mt-7 border-t border-white/10 pt-5">
                  <p className="font-game text-[11px] tracking-[0.26em] text-[#c4a574] uppercase">Your night</p>
                  <ol className="mt-4 space-y-3.5 border-l border-white/15 pl-4">
                    {nightLog.map((e, i) => (
                      <li key={i} className="relative">
                        <span
                          aria-hidden="true"
                          className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-[#0c0d0f]"
                          style={{
                            background:
                              e.kind === "fallout" ? "#ff7a66" : e.ok ? "#7fd6a8" : "#e7b2a4",
                          }}
                        />
                        <p className="font-game text-[11px] tracking-[0.14em] text-[#a8a59c] uppercase">
                          <span className="mr-2 tabular-nums text-[#c4a574]">{hhmm(e.minute)}</span>
                          {e.who.replace(/[-_]+/g, " ")}
                          {e.kind === "fallout" ? (
                            <span className="ml-2 text-[#ff9c8a]">· Came back</span>
                          ) : null}
                        </p>
                        <p
                          className={`mt-0.5 text-sm leading-snug ${e.kind === "fallout" ? "text-[#ffb3a7]" : e.ok ? "text-[#f4f0e6]" : "text-[#e7b2a4]"}`}
                        >
                          {e.text}
                        </p>
                      </li>
                    ))}
                  </ol>
                </div>
              ) : (
                <ul className="mt-7 space-y-2 border-t border-white/10 pt-5">
                  {lines.map((line) => (
                    <li
                      key={line.text}
                      className={line.ok ? "text-sm text-[#f4f0e6]" : "text-sm text-[#e7b2a4]"}
                    >
                      {line.text}
                    </li>
                  ))}
                </ul>
              )}
              {missedSigns.length > 0 && (
                <div className="mt-6 border-t border-white/10 pt-5">
                  <p className="font-game text-[11px] tracking-[0.26em] text-[#c4a574] uppercase">Signs you missed</p>
                  <ul className="mt-3 max-h-40 space-y-2 overflow-y-auto pr-1 text-sm leading-snug text-[#d9d4c8]">
                    {missedSigns.slice(0, 8).map((m, i) => (
                      <li key={i}>
                        <span className="mr-2 font-game text-xs tracking-[0.14em] text-[#a8a59c] uppercase">
                          {m.beat}
                        </span>
                        {m.why}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <PlaybookRecap className="mt-6" />
              <SharpEye />
              <OrgBoard />
              <AfterHoursOffer />
              <div className="mt-7 flex flex-wrap items-start gap-3 border-t border-white/10 pt-5">
                <ShareButton
                  label="Share the night"
                  title={`${callsign} · Harbor`}
                  text={`Harbor ${dayName} — ${scored.title}. ${scored.score}.`}
                  path={nightPath(flags)}
                />
                <button
                  type="button"
                  className="min-h-11 border border-white/20 px-4 font-game text-sm tracking-[0.12em] uppercase transition-colors hover:border-white/40"
                  onClick={() => exportRecord(callsign, flags)}
                >
                  Export record
                </button>
                <button
                  type="button"
                  className="min-h-11 border border-[#c4a574] bg-[#c4a574]/10 px-4 font-game text-sm tracking-[0.12em] text-[#f4f0e6] uppercase transition-colors hover:bg-[#c4a574]/20"
                  onClick={() => {
                    filed.current = false;
                    useHarbor.getState().reset();
                    useMondayPlay.getState().reset();
                    resetAfterHours();
                    useHarbor.getState().setBoot(false);
                  }}
                >
                  Play {dayName} again
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
      {paused && !report ? (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#07090e]/70 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-xs border border-white/10 bg-[#0c0d0f] p-6">
            <p className="text-[10px] tracking-[0.24em] text-[#c4a574]">PAUSED</p>
            <p className="mt-2 font-display text-4xl">{dayName}</p>
            <p className="mt-2 text-sm text-[#a8a59c]">
              Progress is saved. Time paused doesn't count.
            </p>
            <div className="mt-5 flex flex-col border-t border-white/10">
              <button
                type="button"
                className="min-h-12 border-b border-white/10 text-left"
                onClick={() => useHarbor.getState().setPaused(false)}
              >
                Resume
              </button>
              <CameraToggle />
              <ChangeCharacter className="flex min-h-12 items-center justify-between border-b border-white/10 text-left" />
              <a
                href={isExpress() ? "/course/monday-express" : "/course/monday"}
                className="flex min-h-12 items-center justify-between border-b border-white/10"
              >
                <span>Switch to click-through</span>
                <span className="text-sm text-[#a8a59c]">Same decisions, no walking</span>
              </a>
              <a href="/week" className="flex min-h-12 items-center border-b border-white/10">
                The week
              </a>
              <a href="/portal" className="flex min-h-12 items-center">
                Your training record
              </a>
            </div>
          </div>
        </div>
      ) : null}
      {!talk && (!report || (ah && !ahPanel)) ? <Touch driving={driving} /> : null}
      {ah ? <AfterHoursHud coarse={coarse} /> : null}
      {!boot && !report ? (
        <button
          type="button"
          className="absolute right-4 top-4 min-h-11 border border-white/15 bg-[#0c0d0f]/70 px-3 text-[10px] tracking-[0.2em] text-[#d9d4c8] md:right-6"
          onClick={() => useHarbor.getState().setPaused(true)}
        >
          MENU
        </button>
      ) : null}
    </>
  );
}

/**
 * "Skip the walk ▸": after a few seconds on a beat with the next thing still a walk away, a quiet button offers to take
 * you there (sim.ts skipWalk). For people who'd rather not steer; the walk itself is optional, the decisions aren't.
 */
function SkipWalk({ beat }: { beat: string }) {
  const [show, setShow] = useState(false);
  const since = useRef({ beat, t: performance.now() });
  useEffect(() => {
    since.current = { beat, t: performance.now() };
    setShow(false);
  }, [beat]);
  useEffect(() => {
    const id = window.setInterval(() => {
      const to = skipTarget();
      const far = to ? Math.hypot(world.px - to.x, (world.py - to.y) * 0.5, world.pz - to.z) > 4.5 : false;
      // Monday Express keeps the walk short: the offer comes up almost straight away.
      const waited = performance.now() - since.current.t > (isExpress() ? 1200 : 6000);
      setShow(!!to && far && waited && !focusActive() && !world.driving);
    }, 300);
    return () => window.clearInterval(id);
  }, []);
  if (!show) return null;
  return (
    <div
      // Top right, under the finds count: clear of the prompt, the keys row, the thumb pad and the USE button. On a
      // phone it sits above the prompt's row on the right (at bottom-44 the prompt ran over it).
      className="absolute right-4 bottom-64 z-20 sm:bottom-auto sm:top-36 md:right-6 md:top-24"
    >
      <button
        type="button"
        className="drc-rise group flex min-h-11 flex-col items-end justify-center gap-0.5 border border-white/15 py-1.5 bg-[#0c0d0f]/80 px-4 font-game text-sm tracking-[0.14em] text-[#d9d4c8] uppercase backdrop-blur-sm transition-colors hover:border-[#c4a574]/70 hover:text-[#f4f0e6]"
        onClick={() => {
          unlockAudio();
          if (skipWalk()) setShow(false);
        }}
      >
        <span className="text-[10px] tracking-[0.22em] text-[#8f8b82]">Skip the walk</span>
        <span className="flex items-center gap-2 text-[#e8c48a]">
          {pinName(beat)}
          <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">
            ▸
          </span>
        </span>
      </button>
    </div>
  );
}

function Keys() {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-5 hidden justify-center md:flex">
      <div className="flex items-center gap-5 border border-white/10 bg-[#0c0d0f]/75 px-4 py-2 font-game text-sm tracking-wide text-[#d9d4c8] uppercase">
        <span className="flex items-center gap-1.5">
          <Key>W</Key>
          <Key>A</Key>
          <Key>S</Key>
          <Key>D</Key>
          <span className="ml-1">move</span>
        </span>
        <span className="flex items-center gap-1.5">
          <Key wide>Shift</Key>run
        </span>
        <span className="flex items-center gap-1.5">
          <Key wide>Space</Key>use
        </span>
        <span className="flex items-center gap-1.5">
          <Key wide>Esc</Key>menu
        </span>
      </div>
    </div>
  );
}

function useCoarse() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const query = () => {
      const coarse =
        window.matchMedia("(pointer: coarse)").matches ||
        window.matchMedia("(hover: none)").matches;
      setOn(coarse);
    };
    query();
    window.addEventListener("resize", query);
    return () => window.removeEventListener("resize", query);
  }, []);
  return on;
}

function Touch({ driving }: { driving: boolean }) {
  const coarse = useCoarse();
  const [run, setRun] = useState(false);
  if (!coarse) return null;
  return (
    <>
      <MoveStick driving={driving} />
      <p className="pointer-events-none absolute bottom-36 right-24 text-[10px] tracking-[0.2em] text-[#a8a59c]">
        DRAG TO LOOK
      </p>
      <div data-touch className="absolute bottom-6 right-4 z-20 flex flex-col items-center gap-3">
        <button
          type="button"
          className={
            run
              ? "flex h-14 w-14 items-center justify-center rounded-full border border-[#c4a574] bg-[#c4a574]/25 text-[10px] tracking-[0.14em] text-[#f4f0e6]"
              : "flex h-14 w-14 items-center justify-center rounded-full border border-white/30 bg-[#0c0d0f]/75 text-[10px] tracking-[0.14em] text-[#f4f0e6]"
          }
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            const next = !world.touchRun;
            world.touchRun = next;
            setRun(next);
          }}
        >
          RUN
        </button>
        <button
          type="button"
          className="flex h-16 w-16 items-center justify-center rounded-full border border-[#c4a574] bg-[#0c0d0f]/85 text-xs tracking-[0.16em] text-[#f4f0e6]"
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            unlockAudio();
            const live = useHarbor.getState();
            if (live.talk) return;
            world.wantInteract = true;
          }}
        >
          USE
        </button>
      </div>
    </>
  );
}

function MoveStick({ driving }: { driving: boolean }) {
  const zone = useRef<HTMLDivElement>(null);
  const origin = useRef({ x: 0, y: 0 });
  const [knob, setKnob] = useState({ x: 78, y: 150, dx: 0, dy: 0, on: false });

  function release() {
    world.stickX = 0;
    world.stickY = 0;
    setKnob((prev) => ({ ...prev, dx: 0, dy: 0, on: false }));
  }

  function apply(clientX: number, clientY: number) {
    const dx = clientX - origin.current.x;
    const dy = clientY - origin.current.y;
    const max = 56;
    const mag = Math.hypot(dx, dy) || 1;
    const clamp = Math.min(max, mag);
    const nx = (dx / mag) * clamp;
    const ny = (dy / mag) * clamp;
    const rx = nx / max;
    const ry = ny / max;
    const len = Math.hypot(rx, ry);
    const dead = 0.16;
    if (len < dead) {
      world.stickX = 0;
      world.stickY = 0;
    } else {
      const scale = (len - dead) / ((1 - dead) * len);
      world.stickX = Math.max(-1, Math.min(1, rx * scale));
      world.stickY = Math.max(-1, Math.min(1, -ry * scale));
    }
    setKnob((prev) => ({ ...prev, dx: nx, dy: ny, on: true }));
  }

  return (
    <div
      ref={zone}
      data-touch
      className="absolute bottom-0 left-0 z-20 h-56 w-[42vw] max-w-60"
      style={{ touchAction: "none" }}
      onPointerDown={(event) => {
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        unlockAudio();
        origin.current = { x: event.clientX, y: event.clientY };
        const rect = zone.current?.getBoundingClientRect();
        setKnob({
          x: event.clientX - (rect?.left ?? 0),
          y: event.clientY - (rect?.top ?? 0),
          dx: 0,
          dy: 0,
          on: true,
        });
      }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        apply(event.clientX, event.clientY);
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      {knob.on ? (
        <div
          className="absolute h-28 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/45 bg-black/45"
          style={{ left: knob.x, top: knob.y }}
        >
          <div
            className="absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#f4f0e6]/80"
            style={{ marginLeft: knob.dx, marginTop: knob.dy }}
          />
        </div>
      ) : (
        <div className="absolute bottom-8 left-5 h-28 w-28 rounded-full border border-white/35 bg-black/40">
          <div className="absolute left-1/2 top-1/2 h-11 w-11 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/30" />
          <p className="absolute inset-x-0 bottom-2 text-center text-[10px] tracking-[0.18em] text-[#f4f0e6]">
            {driving ? "DRIVE" : "MOVE"}
          </p>
        </div>
      )}
    </div>
  );
}

function MondayFinds() {
  const found = useMondayPlay((st) => st.found);
  const bursts = useMondayPlay((st) => st.bursts);
  return (
    <>
      {bursts.map((b) =>
        b.kind === "puff" ? (
          <Puff key={b.key} x={b.x} y={b.y} z={b.z} />
        ) : (
          <Papers key={b.key} x={b.x} y={b.y} z={b.z} floor={b.floor} />
        ),
      )}
      {MONDAY_FINDS.map((f) => (
        <FindProp key={f.id} find={f} found={!!found[f.id]} />
      ))}
      <ToyDots
        toys={MONDAY_TOYS}
        poked={mondayPresses}
        player={() => ({ x: world.px, z: world.pz, y: world.py })}
      />
    </>
  );
}

function FindsCount() {
  const found = useMondayPlay((st) => st.found);
  const n = MONDAY_FINDS.filter((f) => found[f.id]).length;
  return (
    <p
      key={n}
      className={`pointer-events-none absolute right-4 top-16 z-20 origin-right font-game text-xs tracking-[0.16em] text-[#8fe0b4] md:right-6 ${n ? "drc-bump" : ""}`}
      title="Security slip-ups spotted. Optional."
    >
      FINDS {n}/{MONDAY_FINDS.length}
    </p>
  );
}

function SharpEye() {
  const found = useMondayPlay((st) => st.found);
  const got = MONDAY_FINDS.filter((f) => found[f.id]);
  return (
    <div className="mt-6 border-t border-white/10 pt-5">
      <p className="font-game text-[11px] tracking-[0.26em] text-[#8fe0b4] uppercase">
        Sharp eye · {got.length} of {MONDAY_FINDS.length}
      </p>
      {got.length ? (
        <ul className="mt-2 space-y-1.5 text-sm text-[#d9d4c8]">
          {got.map((f) => (
            <li key={f.id}>
              <span className="text-[#f4f0e6]">{f.label}.</span> {f.why}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-[#a8a59c]">
          {MONDAY_FINDS.length} security slip-ups are hidden in the lobby and on 14. Optional. Play
          again and poke around.
        </p>
      )}
    </div>
  );
}

/** Without the effect chain (low quality), the renderer does the tone mapping itself. */
function ToneFallback() {
  const gl = useThree((s) => s.gl);
  const q = useQuality();
  useEffect(() => {
    gl.toneMapping = q.effects ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  }, [gl, q.effects]);
  return null;
}

/** Monday draws at 30 fps on the title screen, in conversations and on the report. */
function MondayIdle() {
  const ah = useAfterHours((s) => s.active);
  const idle = useHarbor((s) => s.boot || !!s.talk || !!s.report) && !ah;
  useEffect(() => {
    usePerf.getState().setIdle(idle);
    return () => usePerf.getState().setIdle(false);
  }, [idle]);
  return null;
}

/**
 * The moonlight, with its shadow fitted to the 60 m around the player instead of the whole block: fewer
 * things to draw into the shadow map and a sharper result from a smaller map. Same angle as before.
 */
const MOON = new THREE.Vector3(40, 80, -30);
function MoonShadow() {
  const light = useRef<THREE.DirectionalLight>(null);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const l = light.current;
    if (!l) return;
    scene.add(l.target);
    return () => {
      scene.remove(l.target);
    };
  }, [scene]);
  useFrame(() => {
    const l = light.current;
    if (!l) return;
    // Snap to a 2 m grid so shadow edges don't shimmer as you walk.
    const x = walker.y > -50 ? Math.round(walker.x / 2) * 2 : 0;
    const y = walker.y > -50 ? walker.y : 0;
    const z = walker.y > -50 ? Math.round(walker.z / 2) * 2 : 0;
    l.target.position.set(x, y, z);
    l.position.set(x + MOON.x, y + MOON.y, z + MOON.z);
    l.target.updateMatrixWorld();
  });
  return (
    <directionalLight
      ref={light}
      position={[40, 80, -30]}
      intensity={0.32}
      color="#d5e2f4"
      castShadow
      shadow-mapSize-width={1024}
      shadow-mapSize-height={1024}
      shadow-bias={-0.0004}
      shadow-camera-near={1}
      shadow-camera-far={200}
      shadow-camera-left={-30}
      shadow-camera-right={30}
      shadow-camera-top={30}
      shadow-camera-bottom={-30}
    />
  );
}

/** Auto-save while playing, and pause (Esc menu) when the player switches away or goes idle. */
function MondayKeep() {
  useEffect(() => {
    const stopSaves = startMondaySaves();
    const stopAway = watchAway(() => {
      const s = useHarbor.getState();
      if (s.boot || s.report || s.paused) return;
      saveMonday();
      s.setPaused(true);
    });
    const beforeUnload = () => saveMonday();
    window.addEventListener("pagehide", beforeUnload);
    return () => {
      stopSaves();
      stopAway();
      window.removeEventListener("pagehide", beforeUnload);
    };
  }, []);
  return null;
}

/** Game minutes after midnight as HH:MM. */
function hhmm(minute: number) {
  return `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(Math.floor(minute) % 60).padStart(2, "0")}`;
}
