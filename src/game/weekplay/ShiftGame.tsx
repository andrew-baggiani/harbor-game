import { PerfDriver, PerfOverlay, usePerf } from "@/game/perf";
import { CharacterWarmup } from "@/game/genchar";
import { CLEANER_URL, ambient, ambientUrls } from "@/game/floorlife";
import { WEEK_CAST_URLS } from "@/game/cast";
import { readPlayer } from "@/game/players";
import { Briefing, needsBriefing } from "@/game/Briefing";
import { floorMood } from "@/game/layout";
import { Canvas, useThree } from "@react-three/fiber";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { CheckItem } from "@/game/scenarios";
import type { FalloutStep, ShiftDef, WeekBeat, WeekChoice } from "@/content/week/types";
import {
  checkLearner,
  currentRun,
  logDecision,
  logShiftComplete,
  newShiftRun,
  resumeRun,
} from "@/game/telemetry";
import { ago, clearSave, readSave, watchAway, writeSave } from "@/game/save";
import { saveFinds, saveWeek } from "@/game/weekplay/progress";
import {
  COWORKER,
  CW_ALL_ID,
  FINDS,
  NUDGE_AFTER,
  PHONE_NUDGE,
  PLAY_VOICES,
  TOYS,
  cwLineId,
  findLineId,
  placeOf,
  toyPress,
  toySfx,
  type Find,
} from "@/content/week/play";
import { AppScreen } from "@/game/apps/AppScreen";
import { ChangeCharacter } from "@/game/PlayerPicker";
import { screenFor } from "@/content/week/screens";
import { PokeGlow, type GlowSpot } from "@/game/pokeglow";
import { ShiftType } from "@/game/weekplay/ShiftType";
import { foundCard, verdict } from "@/game/reactions";
import { RewindOverlay, clearRewind, rewind } from "@/game/rewind";
import { slotBusy } from "@/game/cards";
import { compileForPlay, keepLights } from "@/game/perf";
import {
  Alarm,
  BeaconProbe,
  BeatProp,
  beacon,
  CastFigure,
  PlayerBody,
  Decor,
  FindProp,
  Inspect,
  Papers,
  Poke,
  Puff,
  Room,
  ToyDots,
  Walker,
  approach,
  heldKind,
  player,
  propVerb,
  type Nearby,
} from "@/game/weekplay/Scene";
import { HarborStage, MonitorArt, NightStage } from "@/game/weekplay/HarborStage";
import {
  EMPTY_WORLD,
  WEEK_DAYS,
  changedSince,
  planted,
  seedStory,
  stageFor,
  type WorldState,
} from "@/content/week/world";
import { reportToIt } from "@/game/world";
import { worldSet } from "@/game/weekplay/worldShift";
import { BakedRoom, setRoomBounds } from "@/game/weekplay/BakedRoom";
import { SETS, type Spot } from "@/game/weekplay/sets";
import { falloutLine, promptLine } from "@/content/week/voices";
import { runOrder } from "@/game/runOrder";
import { blip, sayLine, sayLineNext, stopVoices, unlockAudio } from "@/game/audio";
import { isMusicOn, playSfx, setBed, setBedFor, toggleMusic, warmSounds } from "@/game/sound";
import { helpdeskShort, scenarioLine } from "@/content/playbook";
import { playbook } from "@/game/playbook";
import { PlaybookNote, PlaybookRecap } from "@/game/PlaybookNote";

type Phase = "intro" | "play" | "panel" | "wrap" | "debrief" | "check" | "result";
type Tone = "good" | "bad" | "note";
type Fx = {
  key: number;
  kind: "alarm" | "papers" | "puff";
  set: string;
  x: number;
  y: number;
  z: number;
  floor: number;
};
type Bark = { id: number; who: string; text: string; tone: Tone };

/** Fallout plays at 0.4x the scripted seconds so the player sees it while walking to the next beat. */
const PACE = 400;
const PASS = 0.8;
/** Only runs resumed from before the check was removed show a check score. */
const phaseHadCheck = (r: { ratio: number; passed: boolean }) => r.ratio < 1 || !r.passed;

function shuffle<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function propImage(beat: WeekBeat, flipped: boolean): string | null {
  const file = flipped ? (beat.prop?.b ?? beat.prop?.a) : beat.prop?.a;
  return file ? `/assets/textures/${file}` : null;
}

export function ShiftGame({
  shift,
  onExit,
  world: startWorld,
}: {
  shift: ShiftDef;
  onExit: () => void;
  world?: WorldState;
}) {
  // The week so far (src/content/week/world.ts). Read once for the room; calls to IT update it.
  const [world, setWorld] = useState<WorldState>(startWorld ?? EMPTY_WORLD);
  const [stage] = useState(() => stageFor(startWorld ?? EMPTY_WORLD, shift.id));
  const [card] = useState(() => changedSince(startWorld ?? EMPTY_WORLD, shift.id));
  const [callNote, setCallNote] = useState<string | null>(null);
  const canCallIt = (WEEK_DAYS as readonly string[]).includes(shift.id);
  const [phase, setPhase] = useState<Phase>("intro");
  const [briefing, setBriefing] = useState(false);
  // The beat whose prop is pulled up. It outlives the panel by a moment so the prop can go back down.
  const [inspecting, setInspecting] = useState<WeekBeat | null>(null);
  // Auto-save: what was saved last time (offered on the intro), and whether the shift is paused.
  const [saved] = useState(() => readSave<ShiftSave>(shift.id));
  const [away, setAway] = useState<null | "tab" | "idle">(null);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<Record<string, WeekChoice>>({});
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const [barks, setBarks] = useState<Bark[]>([]);
  const [near, setNear] = useState(false);
  const [fade, setFade] = useState(false);
  const [roomSet, setRoomSet] = useState(shift.beats[0].set);
  const [result, setResult] = useState<{ score: number; ratio: number; passed: boolean } | null>(
    null,
  );
  const timers = useRef<number[]>([]);
  const barkId = useRef(0);
  const [nearItem, setNearItem] = useState<string | null>(null);
  const [found, setFound] = useState<Record<string, true>>({});
  const [poke, setPoke] = useState<{ key: number; x: number; y: number; z: number } | null>(null);
  const presses = useRef<Record<string, number>>({});
  const [fx, setFx] = useState<Fx[]>([]);
  const [shakes, setShakes] = useState<Record<string, number>>({});
  const fxId = useRef(0);
  const addFx = useCallback((f: Omit<Fx, "key">) => {
    const key = (fxId.current += 1);
    setFx((list) => [...list.slice(-5), { ...f, key }]);
    // Papers stay on the floor for a while; the alarm is gone after its pulses.
    timers.current.push(
      window.setTimeout(
        () => setFx((list) => list.filter((x) => x.key !== key)),
        f.kind === "papers" ? 30000 : 4000,
      ),
    );
  }, []);
  const lastProgress = useRef(Date.now());
  const greeted = useRef(false);
  const chatter = useRef(0);
  // What the world-space reactions (reactions.ts) poll to know whether they may land: walking, no panel, no fade.
  const live = useRef({ phase, fade, away: !!away, roomSet });
  live.current = { phase, fade, away: !!away, roomSet };
  const clearToShow = useCallback(() => {
    const l = live.current;
    return l.phase === "play" && !l.fade && !l.away;
  }, []);

  const beat = shift.beats[Math.min(index, shift.beats.length - 1)];
  const set = useMemo(
    () => worldSet(SETS[roomSet], roomSet, shift.id, stage),
    [roomSet, shift.id, stage],
  );
  const spot = phase === "play" && beat.set === roomSet ? set.spots[beat.spot] : null;
  // Save after every decision and find, so a closed tab or a crash costs nothing.
  useEffect(() => {
    if (phase === "intro" || result) return;
    if (index >= shift.beats.length) return;
    writeSave<ShiftSave>(shift.id, {
      runId: currentRun(),
      index,
      picked: Object.fromEntries(Object.entries(picked).map(([k, c]) => [k, c.id])),
      flipped,
      found,
      onTask: timing.current.onTask,
      exploring: timing.current.exploring,
      at: pickedAt.current,
    });
  }, [phase, index, picked, flipped, found, result, shift]);

  // Stepping away (another tab, another window, or 4 minutes without touching anything) pauses the shift.
  useEffect(() => {
    if (phase !== "play" && phase !== "panel") return;
    return watchAway((why) => {
      player.keys.clear();
      player.paused = true;
      setAway((a) => a ?? why);
    });
  }, [phase]);
  useEffect(() => {
    player.paused = !!away;
    return () => {
      player.paused = false;
    };
  }, [away]);

  const resume = (s: ShiftSave) => {
    resumeRun(s.runId);
    const byId = new Map(
      shift.beats.flatMap((b) => b.scenario.choices.map((c) => [c.id, c] as const)),
    );
    const p: Record<string, WeekChoice> = {};
    for (const [k, id] of Object.entries(s.picked)) {
      const c = byId.get(id);
      if (c) p[k] = c as WeekChoice;
    }
    setPicked(p);
    setFlipped(s.flipped ?? {});
    setFound(s.found ?? {});
    pickedAt.current = s.at ?? {};
    timing.current.onTask = s.onTask ?? 0;
    timing.current.exploring = s.exploring ?? 0;
    const at = Math.min(s.index, shift.beats.length - 1);
    setIndex(at);
    const set = shift.beats[at].set;
    setRoomSet(set);
    placePlayer(set);
    setPhase("play");
  };

  // Draw at 30 fps while reading (panels, briefing, debrief); 60 while walking.
  useEffect(() => {
    usePerf.getState().setIdle(phase !== "play" || briefing || !!away);
    return () => usePerf.getState().setIdle(false);
  }, [phase, briefing, away]);
  useEffect(() => {
    if (phase === "panel" && beat.prop && beat.set === roomSet) {
      setInspecting(beat);
      return;
    }
    const t = window.setTimeout(() => setInspecting(null), 700);
    return () => window.clearTimeout(t);
  }, [phase, beat, roomSet]);
  const place = placeOf(roomSet);
  const toysHere = useMemo(() => TOYS.filter((t) => t.place === place), [place]);
  const findsHere = useMemo(() => FINDS.filter((f) => f.place === place), [place]);
  const shiftFinds = useMemo(() => {
    const places = new Set(shift.beats.map((b) => placeOf(b.set)));
    return FINDS.filter((f) => places.has(f.place));
  }, [shift]);
  const items = useMemo<Nearby[]>(
    () => [
      ...toysHere.map((t) => ({ id: t.id, x: t.x, z: t.z, r: t.r ?? 1.3 })),
      ...findsHere
        .filter((f) => !found[f.id])
        .map((f) => ({ id: f.id, x: f.x, z: f.z, r: f.r ?? 1.3 })),
    ],
    [toysHere, findsHere, found],
  );
  const itemToy = nearItem ? toysHere.find((t) => t.id === nearItem) : undefined;
  const itemFind = nearItem ? findsHere.find((f) => f.id === nearItem) : undefined;
  // What Space would act on right now glows (pokeglow.tsx): the thing you can poke, or the beat when you're at it.
  const glowAt = (): GlowSpot => {
    const floor = set.harbor?.y ?? 0;
    const it = itemToy ?? itemFind;
    if (it) return { x: it.x, y: it.y, z: it.z, s: 0.8, floor };
    if (!near || !spot) return null;
    if (beat.cast && !beat.voiceOnly)
      return {
        x: spot.fx ?? spot.x + 0.9,
        y: floor + 1.15,
        z: spot.fz ?? spot.z + 1.1,
        s: 1.3,
        floor,
      };
    return { x: spot.x, y: spot.py + 0.15, z: spot.z, s: 0.8, floor };
  };

  const placePlayer = useCallback((kind: typeof roomSet) => {
    const s = SETS[kind];
    setRoomBounds({ x0: -s.w / 2, x1: s.w / 2, z0: -s.d / 2, z1: s.d / 2 });
    player.x = s.spawn.x;
    player.z = s.spawn.z;
    player.yaw = s.spawn.yaw;
    player.face = s.spawn.yaw + Math.PI;
    player.camDist = 0.5;
    player.pitch = -0.08;
  }, []);

  // Floor 14's extras (floorlife.tsx) stay home when tonight's cast includes the same person.
  useEffect(() => {
    ambient.skip = new Set(shift.beats.some((b) => b.cast === "contractor") ? [CLEANER_URL] : []);
    return () => {
      ambient.skip = new Set();
    };
  }, [shift]);

  useEffect(() => {
    newShiftRun();
    void checkLearner();
    placePlayer(shift.beats[0].set);
    const down = (e: KeyboardEvent) => {
      player.keys.add(e.code);
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code))
        e.preventDefault();
    };
    const up = (e: KeyboardEvent) => player.keys.delete(e.code);
    const blur = () => player.keys.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      for (const t of timers.current) window.clearTimeout(t);
      clearRewind();
      player.keys.clear();
    };
  }, [placePlayer, shift]);

  const pushBark = useCallback((who: string, text: string, bad: boolean | Tone) => {
    const id = (barkId.current += 1);
    const tone: Tone = bad === true ? "bad" : bad === false ? "good" : bad;
    setBarks((list) => [...list.slice(-3), { id, who, text, tone }]);
    timers.current.push(
      window.setTimeout(() => setBarks((list) => list.filter((b) => b.id !== id)), 9000),
    );
  }, []);

  /** The player calls IT (the card on the intro, or the phone button). Reporting is always the right move. */
  const callIt = useCallback(
    async (via: "card" | "hotline") => {
      const wasPlanted = planted(world) && !world.reported;
      const next = await reportToIt(shift.id, via);
      setWorld(next);
      const line =
        stage === "breach"
          ? "Thanks. Pull the network cable, leave it powered on, and don't touch the note. We're on our way up."
          : wasPlanted
            ? "Thanks for calling it in. We're resetting your password and checking your laptop now. That's exactly the call we want."
            : "Nothing odd on our end right now. Thanks for checking in; call any time something feels off.";
      setCallNote(line);
      if (via === "hotline") pushBark(helpdeskShort(playbook()) || "IT Service Desk · ext 4100", line, "good");
    },
    [world, shift.id, stage, pushBark],
  );

  const open = useCallback(() => {
    if (phase !== "play" || !near) return;
    if (beat.prop?.reveal) setFlipped((f) => ({ ...f, [beat.scenario.id]: true }));
    player.keys.clear();
    unlockAudio();
    const line = promptLine(beat);
    sayLine(line.id, line.text, line.kind, line.who, "dialog");
    setPhase("panel");
  }, [beat, near, phase]);

  /** Skip the walk: a dip to black and you're standing at the gold light, facing what it's about. */
  const skipWalk = useCallback(() => {
    if (phase !== "play" || !spot || fade) return;
    const to = approach(spot);
    player.keys.clear();
    setFade(true);
    timers.current.push(
      window.setTimeout(() => {
        player.x = to.x;
        player.z = to.z;
        // Camera looks down -Z at yaw 0: face the spot from where you stand.
        player.yaw = Math.atan2(-(spot.x - to.x), -(spot.z - to.z));
        player.face = player.yaw + Math.PI;
        player.pitch = -0.12;
        lastProgress.current = Date.now();
        timers.current.push(window.setTimeout(() => setFade(false), 120));
      }, 380),
    );
  }, [phase, spot, fade]);

  const pokeItem = useCallback(
    (id: string) => {
      unlockAudio();
      timing.current.lastPoke = performance.now();
      const toy = TOYS.find((t) => t.id === id);
      if (toy) {
        const n = presses.current[id] ?? 0;
        presses.current[id] = n + 1;
        const press = toyPress(toy, n);
        if (press.line) {
          pushBark(toy.who ?? toy.label, press.line.text, "note");
          sayLine(
            press.line.id,
            press.line.text,
            PLAY_VOICES[toy.who ?? ""] ?? "narrator",
            toy.who ?? toy.label,
            "chatter",
          );
        }
        setPoke({ key: Date.now(), x: toy.x, y: toy.y, z: toy.z });
        if (press.papers)
          addFx({
            kind: "papers",
            set: roomSet,
            x: toy.x,
            y: toy.y + 0.3,
            z: toy.z + 0.35,
            floor: SETS[roomSet].harbor?.y ?? 0,
          });
        if (press.puff)
          addFx({
            kind: "puff",
            set: roomSet,
            x: toy.x,
            y: toy.y + 0.4,
            z: toy.z + 0.25,
            floor: SETS[roomSet].harbor?.y ?? 0,
          });
        playSfx(toySfx(toy, press.sfx), 0.7, () => blip(440 + (n % 3) * 90));
        return;
      }
      const find = FINDS.find((f) => f.id === id);
      if (!find || found[id]) {
        if (find) pushBark(find.label, find.line, "note");
        return;
      }
      const next = { ...found, [id]: true as const };
      setFound(next);
      playSfx("sfx-find", 0.6, () => blip(780));
      foundCard(
        shiftFinds.filter((f) => next[f.id]).length,
        shiftFinds.length,
        { x: find.x, y: find.y + 0.75, z: find.z },
        clearToShow,
      );
      setPoke({ key: Date.now(), x: find.x, y: find.y + 0.1, z: find.z });
      pushBark(`Found · ${find.label}`, find.line, "good");
      sayLine(findLineId(find), find.line, "narrator", find.label, "chatter");
      if (find.place === "f14") {
        const left = FINDS.filter((f) => f.place === "f14" && !next[f.id]).length;
        const k = chatter.current++ % COWORKER.onFind.length;
        const line = left === 0 ? COWORKER.allFound : COWORKER.onFind[k];
        const lid = left === 0 ? CW_ALL_ID : cwLineId("find", k);
        timers.current.push(
          window.setTimeout(() => {
            pushBark(COWORKER.who, line, "note");
            sayLineNext(lid, line, "man", COWORKER.who, "chatter");
          }, 1400),
        );
      }
    },
    [found, pushBark, addFx, roomSet, shiftFinds, clearToShow],
  );

  // Music and room tone follow the room. Quiet on the intro, the debrief and the check.
  const [musicOn, setMusicOn] = useState(true);
  useEffect(() => setMusicOn(isMusicOn()), []);
  useEffect(() => {
    if (phase === "play" || phase === "panel") setBedFor(roomSet === "server" ? "server" : place);
    else setBed(null, null);
  }, [phase, roomSet, place]);
  useEffect(() => {
    floorMood.slips = 0;
    return () => {
      setBed(null, null);
      stopVoices();
    };
  }, []);

  // Time on the decisions vs. exploring. Exploring = walking away from the gold light, or a few seconds
  // around each poke or find. Reported with the completion so curiosity never reads as slow.
  const timing = useRef({ onTask: 0, exploring: 0, lastDist: Infinity, lastPoke: -1e9, last: 0 });
  // Seconds into the shift when each decision was made, for the end-of-night timeline.
  const pickedAt = useRef<Record<string, number>>({});
  const timingSpot = useRef<{ x: number; z: number } | null>(null);
  timingSpot.current = spot ? approach(spot) : null;
  useEffect(() => {
    if (phase !== "play" && phase !== "panel") return;
    const t = timing.current;
    t.last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(1, (now - t.last) / 1000);
      t.last = now;
      if (player.paused || document.hidden) return;
      if (phase === "panel") {
        t.onTask += dt;
        return;
      }
      const target = timingSpot.current;
      const dist = target ? Math.hypot(player.x - target.x, player.z - target.z) : 0;
      const away = player.moving && dist > 1.5 && dist >= t.lastDist - 0.02;
      const poking = now - t.lastPoke < 2500;
      if (away || poking) t.exploring += dt;
      else t.onTask += dt;
      t.lastDist = dist;
    }, 250);
    return () => window.clearInterval(id);
  }, [phase]);

  // Test hook for automated play-throughs: the live phase and beat, and the same moves a player has.
  const hook = useRef({ phase, index, spot, near, open, skipWalk, choose: (_pick: "good" | "bad") => {} });
  hook.current = { ...hook.current, phase, index, spot, near, open, skipWalk };
  useEffect(() => {
    (window as unknown as { __drcShift?: unknown }).__drcShift = {
      phase: () => hook.current.phase,
      index: () => hook.current.index,
      near: () => hook.current.near,
      spot: () => hook.current.spot,
      open: () => hook.current.open(),
      skip: () => hook.current.skipWalk(),
      choose: (pick: "good" | "bad") => hook.current.choose(pick),
      goTo: () => {
        const sp = hook.current.spot;
        if (!sp) return false;
        const to = approach(sp);
        player.x = to.x;
        player.z = to.z;
        player.yaw = Math.atan2(-(sp.x - to.x), -(sp.z - to.z));
        return true;
      },
    };
  }, []);

  // Test hook for automated checks: jump to another room of the tower.
  useEffect(() => {
    (window as unknown as { __drcRoom?: (k: typeof roomSet) => void }).__drcRoom = (k) => {
      setRoomSet(k);
      placePlayer(k);
    };
  }, [placePlayer]);

  // Back on the main path counts as progress. Wandering off for long gets one gentle nudge per 45 s.
  useEffect(() => {
    if (phase === "play") lastProgress.current = Date.now();
  }, [phase, index]);
  useEffect(() => {
    const t = window.setInterval(() => {
      if (phase !== "play" || near) return;
      if (Date.now() - lastProgress.current < NUDGE_AFTER) return;
      lastProgress.current = Date.now();
      const onFloor = place === "f14";
      const k = chatter.current++ % COWORKER.nudge.length;
      const line = onFloor ? COWORKER.nudge[k] : PHONE_NUDGE.text;
      pushBark(onFloor ? COWORKER.who : "Phone", line, "note");
      if (onFloor) sayLineNext(cwLineId("nudge", k), line, "man", COWORKER.who, "chatter");
    }, 1000);
    return () => window.clearInterval(t);
  }, [phase, near, place, pushBark]);

  // The coworker says hello the first time a run reaches floor 14.
  useEffect(() => {
    if (phase !== "play" || place !== "f14" || greeted.current) return;
    greeted.current = true;
    let n = 0;
    try {
      n = Number(window.localStorage.getItem("drc-hello") ?? 0);
      window.localStorage.setItem("drc-hello", String(n + 1));
    } catch {
      /* no storage, no memory of the kayak */
    }
    const k = n % COWORKER.hello.length;
    timers.current.push(
      window.setTimeout(() => {
        pushBark(COWORKER.who, COWORKER.hello[k], "note");
        sayLineNext(cwLineId("hello", k), COWORKER.hello[k], "man", COWORKER.who, "chatter");
      }, 2500),
    );
  }, [phase, place, pushBark]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        (e.code === "KeyE" || e.code === "Enter" || e.code === "Space") &&
        phase === "play" &&
        !player.paused
      ) {
        if (nearItem) pokeItem(nearItem);
        else if (near) open();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, phase, near, nearItem, pokeItem]);

  const choose = (choice: WeekChoice) => {
    const id = beat.scenario.id;
    pickedAt.current[id] = timing.current.onTask + timing.current.exploring;
    setPicked((p) => ({ ...p, [id]: choice }));
    logDecision(choice.id, shift.id);
    if (!choice.ok) floorMood.slips += 1;
    {
      // The call lands where it was made, once the panel has closed (or in front of you if the next beat is elsewhere).
      const sp = SETS[beat.set].spots[beat.spot];
      const nextSet = shift.beats[index + 1]?.set ?? beat.set;
      const stay = sp && nextSet === roomSet;
      verdict({
        ok: choice.ok,
        echo: !!beat.timeline?.[choice.id]?.length,
        at: stay ? { x: sp.x, y: sp.py + 1.0, z: sp.z } : { screenX: 0, screenY: 0.34, depth: 6 },
        minute: null,
        clear: clearToShow,
      });
    }
    const steps: FalloutStep[] = beat.timeline?.[choice.id] ?? [];
    if (choice.ok) pushBark(beat.scenario.prompt.who, choice.debrief, false);
    else if (!steps.length) pushBark(beat.scenario.prompt.who, choice.debrief, true);
    {
      // The company's own procedure for this decision (its playbook), a beat after the feedback. Wording only.
      const pb = playbook();
      const own = scenarioLine(pb, id);
      if (own) timers.current.push(window.setTimeout(() => pushBark(pb.companyName ? `At ${pb.companyName}` : "At your company", own, "good"), 1600));
    }
    steps.forEach((step, i) => {
      timers.current.push(
        window.setTimeout(() => {
          if (step.flip) setFlipped((f) => ({ ...f, [id]: true }));
          // The first time the call comes back, the night winds back to it for a moment (rewind.tsx).
          if (i === 0 && clearToShow()) rewind({ fromMinute: null, toMinute: null, line: choice.label, where: SETS[beat.set].spots[beat.spot]?.label ?? beat.scenario.prompt.who });
          pushBark(step.who, step.text, true);
          // The room shows it too: the prop jolts, and a flip sets off a red pulse where it happened.
          const kind = step.fx ?? (step.flip ? "alarm" : "buzz");
          const sp = SETS[beat.set].spots[beat.spot];
          if (kind !== "none" && sp) {
            setShakes((m) => ({ ...m, [id]: performance.now() }));
            const floorY = SETS[beat.set].harbor?.y ?? 0;
            if (kind === "alarm") {
              addFx({
                kind: "alarm",
                set: beat.set,
                x: sp.x,
                y: sp.py + 0.25,
                z: sp.z,
                floor: floorY,
              });
              playSfx("sfx-alarm", 0.45, () => {
                blip(220);
                timers.current.push(window.setTimeout(() => blip(180), 220));
              });
            } else playSfx("sfx-buzz", 0.5);
            if (kind === "papers")
              addFx({
                kind: "papers",
                set: beat.set,
                x: sp.x,
                y: sp.py + 0.1,
                z: sp.z,
                floor: floorY,
              });
          }
          const line = falloutLine(choice.id, i, step.who, step.text, beat);
          if (line) sayLineNext(line.id, line.text, line.kind, line.who);
        }, step.at * PACE),
      );
    });
    const nextIndex = index + 1;
    if (nextIndex >= shift.beats.length) {
      setIndex(nextIndex);
      setPhase("wrap");
      return;
    }
    const next = shift.beats[nextIndex];
    setIndex(nextIndex);
    if (next.set !== roomSet) {
      setFade(true);
      timers.current.push(
        window.setTimeout(() => {
          setRoomSet(next.set);
          placePlayer(next.set);
          setPhase("play");
          timers.current.push(window.setTimeout(() => setFade(false), 120));
        }, 650),
      );
    } else setPhase("play");
  };

  hook.current.choose = (pick) => {
    if (phase !== "panel") return;
    const c = beat.scenario.choices.find((x) => (pick === "good" ? x.ok : !x.ok));
    if (c) choose(c as WeekChoice);
  };

  // Beats can share a spot (the same desk all night). Show the live or latest one there, never two at once.
  const shownProps = useMemo(() => {
    const bySpot = new Map<string, { b: WeekBeat; i: number }>();
    shift.beats.forEach((b, i) => {
      if (b.set !== roomSet) return;
      const cur = bySpot.get(b.spot);
      const live = Math.min(index, shift.beats.length - 1);
      if (!cur || (i <= live && i > cur.i) || (cur.i > live && i < cur.i))
        bySpot.set(b.spot, { b, i });
    });
    return [...bySpot.values()];
  }, [index, roomSet, shift]);

  const castBeat = phase === "play" || phase === "panel" ? beat : null;
  const castSpot =
    castBeat && castBeat.cast && !castBeat.voiceOnly && castBeat.set === roomSet
      ? set.spots[castBeat.spot]
      : null;

  /** File the shift. Played shifts end here with no quiz: the decisions on the floor are the assessment. A ratio is only
   *  passed in when an old saved run still has a knowledge check to finish. */
  const finish = (ratio: number | null) => {
    const beatsScore = Math.round(
      shift.beats.reduce((sum, b) => sum + (picked[b.scenario.id]?.score ?? 0), 0) /
        shift.beats.length,
    );
    const passed = ratio === null || ratio >= PASS;
    saveWeek(shift.id, beatsScore, passed);
    saveFinds(shift.id, Object.keys(found));
    if (passed) clearSave(shift.id);
    if (passed)
      logShiftComplete(shift.id, {
        onTask: timing.current.onTask,
        exploring: timing.current.exploring,
        finds: shiftFinds.filter((f) => found[f.id]).length,
        findsTotal: shiftFinds.length,
      });
    setResult({ score: beatsScore, ratio: ratio ?? 1, passed });
    setPhase("result");
  };
  return (
    <div
      className="relative h-dvh w-full select-none overflow-hidden bg-[#07090e] text-[#f4f0e6]"
      style={{ touchAction: "none" }}
    >
      <Canvas
        className="h-full w-full"
        dpr={[1, 1.5]}
        frameloop="demand"
        shadows
        camera={{ fov: 62, near: 0.05, far: 500 }}
        gl={{ antialias: true, powerPreference: "high-performance" }}
        onCreated={({ gl }) => {
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
          gl.setClearColor("#07090e");
        }}
      >
        <PerfDriver />
        <CharacterWarmup urls={[...WEEK_CAST_URLS, ...ambientUrls(), readPlayer()?.url ?? ""]} />
        {set.harbor ? (
          <HarborStage />
        ) : set.baked ? (
          <NightStage warm>
            <Suspense fallback={null}>
              <BakedRoom key={set.baked} file={set.baked} />
            </Suspense>
          </NightStage>
        ) : (
          <>
            <fog attach="fog" args={["#0c1016", 9, 26]} />
            <Room set={set} />
          </>
        )}
        <Decor set={set} />
        {stage === "breach" &&
          roomSet === "floor" &&
          [
            "Desk_Monitor_Screens",
            "Desk_Monitor_Screens_Baked",
            "Monitor_Desk07_Screen",
            "MeetingRoom_TV_Screen",
          ].map((n) => (
            <MonitorArt
              key={n}
              name={n}
              prop={null}
              idleText="Your files are unavailable."
              flipped={false}
            />
          ))}
        {Object.entries(set.spots)
          .filter(([, sp]) => sp.monitor)
          .map(([key, sp]) => {
            const shown = shownProps.find(({ b }) => b.spot === key);
            const prop = shown && shown.b.prop?.kind === "screen" ? shown.b.prop : null;
            return (
              <MonitorArt
                key={key}
                name={sp.monitor!}
                prop={prop}
                idle={set.idle}
                idleText={set.idleText}
                flipped={!!(shown && flipped[shown.b.scenario.id])}
              />
            );
          })}
        {shownProps.map(({ b, i }) => (
          <BeatProp
            key={b.scenario.id}
            beat={b}
            set={set}
            flipped={!!flipped[b.scenario.id]}
            live={phase === "play" && i === index}
            shakeAt={shakes[b.scenario.id] ?? 0}
            held={inspecting?.scenario.id === b.scenario.id && heldKind(b.prop)}
          />
        ))}
        {inspecting && (
          <Inspect
            key={inspecting.scenario.id}
            beat={inspecting}
            set={set}
            flipped={!!flipped[inspecting.scenario.id]}
            open={phase === "panel" && inspecting.scenario.id === beat.scenario.id}
          />
        )}
        {castBeat && castSpot && (
          <CastFigure
            slot={castBeat.cast!}
            x={castSpot.fx ?? castSpot.x + 0.9}
            z={castSpot.fz ?? castSpot.z + 1.1}
            y={set.harbor?.y ?? 0}
            talking={phase === "panel"}
          />
        )}
        {/* The coworker at the next desk who talks to you on floor 14 (the kayak, the chair spins) is always there to see,
            unless a beat is using that very spot. */}
        {place === "f14" &&
          roomSet === "floor" &&
          castSpot !== set.spots.nextdesk &&
          set.spots.nextdesk && (
            <CastFigure
              slot="next-desk"
              x={set.spots.nextdesk.fx ?? set.spots.nextdesk.x}
              z={set.spots.nextdesk.fz ?? set.spots.nextdesk.z}
              y={set.harbor?.y ?? 0}
            />
          )}
        {findsHere.map((f) => (
          <FindProp key={f.id} find={f} found={!!found[f.id]} />
        ))}
        {poke && <Poke key={poke.key} x={poke.x} y={poke.y} z={poke.z} />}
        {/* Mounted for the whole shift and blanked outside play: unmounting them on every panel disposed their
            materials, and their shaders compiled again each time you walked off from a decision. */}
        <ToyDots
          toys={toysHere}
          poked={presses.current}
          player={() => (phase === "play" ? player : { x: 1e4, z: 1e4 })}
        />
        <PokeGlow at={() => (phase === "play" ? glowAt() : null)} />
        <RoomWarmup room={roomSet} />
        <ShiftType
          shiftKey={shift.id}
          day={shift.kind === "track" ? `${shift.day} track` : shift.day}
          title={shift.title}
          playing={phase === "play" && !fade}
          beatIndex={index}
          beatCount={shift.beats.length}
          spot={spot}
          tag={
            castBeat && castSpot
              ? {
                  name: castBeat.scenario.prompt.who,
                  role: castSpot.label,
                  x: castSpot.fx ?? castSpot.x + 0.9,
                  y: (set.harbor?.y ?? 0) + 1.78,
                  z: castSpot.fz ?? castSpot.z + 1.1,
                }
              : null
          }
        />
        {fx
          .filter((f) => f.set === roomSet)
          .map((f) =>
            f.kind === "alarm" ? (
              <Alarm key={f.key} x={f.x} y={f.y} z={f.z} />
            ) : f.kind === "puff" ? (
              <Puff key={f.key} x={f.x} y={f.y} z={f.z} />
            ) : (
              <Papers key={f.key} x={f.x} y={f.y} z={f.z} floor={f.floor} />
            ),
          )}
        <Suspense fallback={null}>
          <PlayerBody floor={set.harbor?.y ?? 0} />
        </Suspense>
        <BeaconProbe spot={spot ? { x: spot.x, y: set.harbor?.y ?? 0, z: spot.z } : null} />
        <Walker
          set={set}
          target={spot ? { ...approach(spot), lx: spot.x, ly: spot.py, lz: spot.z } : null}
          onNear={setNear}
          items={phase === "play" ? items : []}
          onItem={setNearItem}
        />
      </Canvas>
      {away && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#07090e]/80 p-5 font-ui">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#10141b] p-6 text-center"
          >
            <h2 className="font-display text-3xl">Paused</h2>
            <p className="mt-3 text-[#d8d2c4]">
              {away === "idle"
                ? "You've been away for a few minutes, so the shift paused."
                : "You switched away, so the shift paused."}{" "}
              Your progress is saved, and time away doesn't count.
            </p>
            <button
              type="button"
              autoFocus
              onClick={() => setAway(null)}
              className="mt-6 rounded-full bg-[#c4a574] px-6 py-3 font-game tracking-[0.12em] text-[#14110c]"
            >
              CONTINUE
            </button>
          </div>
        </div>
      )}
      <PerfOverlay />

      <LookLayer active={phase === "play"} />
      {spot && !near && <Waypoint label={spot.label} />}
      <RewindOverlay />
      <div
        className={`pointer-events-none absolute inset-0 bg-black transition-opacity duration-500 ${fade ? "opacity-100" : "opacity-0"}`}
      />

      {/* Same soft scrim as Monday's HUD: the header stays readable over bright rooms. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-48 bg-gradient-to-b from-[#07090e]/75 via-[#07090e]/30 to-transparent sm:h-36" />
      {/* On a phone the buttons wrap under the title instead of squeezing it to a word a line. */}
      <header className="pointer-events-none absolute left-4 top-4 right-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <p className="font-game text-xs tracking-[0.22em] text-[#c4a574]">
            {shift.kind === "track" ? `${shift.day.toUpperCase()} TRACK` : shift.day.toUpperCase()}{" "}
            · {set.name.toUpperCase()}
          </p>
          <p className="mt-1 font-display text-xl">{shift.title}</p>
          {phase === "play" && (
            <p className="mt-2 max-w-[22rem] text-sm text-[#d8d2c4]">{beat.objective}</p>
          )}
        </div>
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2 sm:gap-3">
          {shiftFinds.length > 0 && (
            <span
              key={shiftFinds.filter((f) => found[f.id]).length}
              className={`inline-block font-game text-xs tracking-[0.14em] text-[#8fe0b4] ${shiftFinds.some((f) => found[f.id]) ? "drc-bump" : ""}`}
              title="Security slip-ups spotted. Optional."
            >
              FINDS {shiftFinds.filter((f) => found[f.id]).length}/{shiftFinds.length}
            </span>
          )}
          <span className="font-game text-sm tracking-[0.14em] text-[#a8a59c]">
            {Math.min(index + (phase === "panel" ? 1 : 0), shift.beats.length)}/{shift.beats.length}
          </span>
          {canCallIt && (phase === "play" || phase === "panel") && (
            <button
              type="button"
              onClick={() => void callIt("hotline")}
              className="rounded-full border border-[#7fd6a8]/50 px-3 py-1 text-xs text-[#bfeed4] hover:bg-[#7fd6a8]/10"
              title="Call the IT service desk about anything that seems off, your own mistakes included"
            >
              {(() => {
                // The company's helpdesk when its playbook names one; the floor's own extension otherwise.
                const pb = playbook();
                const who = pb.helpdeskName ? (pb.helpdeskName.length > 22 ? `${pb.helpdeskName.slice(0, 21)}…` : pb.helpdeskName) : "IT";
                return `Call ${who} · ${pb.helpdeskPhone || (pb.helpdeskName ? "" : "4100")}`.replace(/ · $/, "");
              })()}
            </button>
          )}
          <button
            type="button"
            onClick={() => setMusicOn(toggleMusic())}
            aria-pressed={musicOn}
            className="rounded-full border border-white/15 px-3 py-1 text-xs text-[#d8d2c4] hover:bg-white/10"
          >
            Music {musicOn ? "on" : "off"}
          </button>
          <a
            href={`/course/${shift.id}`}
            className="rounded-full border border-white/15 px-3 py-1 text-xs text-[#d8d2c4] hover:bg-white/10"
            title="Same decisions on the same screens, without walking around. Picks up at this decision."
          >
            Click-through
          </a>
          <button
            type="button"
            onClick={onExit}
            className="rounded-full border border-white/15 px-3 py-1 text-xs text-[#d8d2c4] hover:bg-white/10"
          >
            Leave
          </button>
        </div>
      </header>

      <div className="pointer-events-none absolute bottom-28 left-4 flex max-w-[24rem] flex-col gap-2 sm:bottom-6">
        {barks.map((b) => (
          <div
            key={b.id}
            className={`rounded-xl border px-3 py-2 text-sm backdrop-blur ${
              b.tone === "bad"
                ? "border-[#ff7a66]/40 bg-[#2a0f0f]/80"
                : b.tone === "good"
                  ? "border-[#7fd6a8]/30 bg-[#0d1f18]/80"
                  : "border-[#c4a574]/30 bg-[#17140e]/85"
            }`}
          >
            <span
              className={`mr-2 font-game text-xs tracking-[0.14em] ${b.tone === "bad" ? "text-[#ff9c8a]" : b.tone === "good" ? "text-[#8fe0b4]" : "text-[#d9bf8f]"}`}
            >
              {b.who.toUpperCase()}
            </span>
            {b.text}
          </div>
        ))}
      </div>

      {phase === "play" && near && !nearItem && (
        <button
          type="button"
          onClick={open}
          className="drc-poke absolute bottom-10 right-6 rounded-full bg-[#e0bd84] sm:bottom-8 sm:right-auto sm:left-1/2 sm:-translate-x-1/2 px-6 py-3 font-game text-base tracking-[0.12em] text-[#14110c] shadow-lg"
        >
          <span className="mr-2 hidden rounded border border-[#14110c]/40 px-1.5 py-0.5 text-xs sm:inline">
            SPACE
          </span>
          {beat.cast && !beat.voiceOnly ? "TALK" : propVerb(beat.prop)}
        </button>
      )}

      {phase === "play" && nearItem && (itemToy || itemFind) && (
        <button
          type="button"
          onClick={() => pokeItem(nearItem)}
          className="drc-poke absolute bottom-10 right-6 rounded-full border border-[#e8c48a] bg-[#14110c]/90 sm:bottom-8 sm:right-auto sm:left-1/2 sm:-translate-x-1/2 px-5 py-2.5 font-game text-sm tracking-[0.12em] text-[#e7c48a] shadow-lg backdrop-blur"
        >
          <span className="mr-2 hidden rounded border border-[#e8c48a]/60 px-1.5 py-0.5 text-xs text-[#fff4dc] sm:inline">
            SPACE
          </span>
          {itemFind && !found[itemFind.id] ? "CHECK" : "POKE"} ·{" "}
          {(itemToy?.label ?? itemFind?.label ?? "").toUpperCase()}
        </button>
      )}

      {phase === "play" && <TouchStick />}
      {phase === "play" && spot && !near && !nearItem && (
        <SkipButton key={index} label={spot.label} spot={spot} onSkip={skipWalk} />
      )}

      {phase === "intro" && (
        <Overlay>
          <p className="font-game text-xs tracking-[0.22em] text-[#c4a574]">
            {shift.kind === "track" ? `${shift.day.toUpperCase()} TRACK` : shift.day.toUpperCase()}
          </p>
          <h1 className="mt-2 font-display text-4xl">{shift.title}</h1>
          <p className="mt-3 text-[#d8d2c4]">{shift.intro}</p>
          {shift.audience && <p className="mt-3 text-sm text-[#a8a59c]">For: {shift.audience}</p>}
          {card && (
            <div
              className={`mt-5 rounded-xl border p-4 ${stage === "breach" ? "border-[#ff7a66]/40 bg-[#2a0f0f]/60" : stage === "contained" ? "border-[#7fd6a8]/30 bg-[#0d1f18]/60" : "border-[#c4a574]/30 bg-[#17140e]/70"}`}
            >
              <p className="font-game text-xs tracking-[0.18em] text-[#d9bf8f]">
                {card.title.toUpperCase()}
              </p>
              <ul className="mt-2 space-y-1.5 text-[15px] text-[#ece6da]">
                {card.lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
              {card.canCall && !callNote && (
                <button
                  type="button"
                  onClick={() => void callIt("card")}
                  className="mt-3 rounded-full border border-[#7fd6a8]/60 px-4 py-2 text-sm text-[#bfeed4] hover:bg-[#7fd6a8]/10"
                >
                  Call IT about it now
                </button>
              )}
              {callNote && <p className="mt-3 text-sm text-[#8fe0b4]">IT: {callNote}</p>}
            </div>
          )}
          <p className="mt-5 text-sm text-[#a8a59c]">
            Walk with WASD or the arrow keys, drag to look. On a phone, use the left thumb pad. The
            gold light marks what needs you. Press Space to talk, look or poke. Poke around too:
            things react, and a few security slip-ups are hidden in every room.
          </p>
          <ChangeCharacter className="mt-3 flex items-center gap-3 text-sm text-[#a8a59c] hover:text-[#f4f0e6]" />
          <p className="mt-2 text-sm text-[#a8a59c]">
            Rather not walk around?{" "}
            <a href={`/course/${shift.id}`} className="text-[#c4a574] underline underline-offset-4">
              Take the click-through version
            </a>
            : same decisions and screens, and it counts the same.
          </p>
          {saved && saved.index > 0 && saved.index < shift.beats.length ? (
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  unlockAudio();
                  warmSounds();
                  resume(saved);
                }}
                className="rounded-full bg-[#c4a574] px-6 py-3 font-game tracking-[0.12em] text-[#14110c]"
              >
                PICK UP WHERE YOU LEFT OFF
              </button>
              <button
                type="button"
                onClick={() => {
                  clearSave(shift.id);
                  unlockAudio();
                  warmSounds();
                  if (needsBriefing()) setBriefing(true);
                  else setPhase("play");
                }}
                className="rounded-full border border-white/20 px-5 py-3 text-sm text-[#d8d2c4] hover:border-white/40"
              >
                Start over
              </button>
              <p className="w-full text-sm text-[#a8a59c]">
                Saved {ago(saved.savedAt)}, {saved.index} of {shift.beats.length} decisions made.
              </p>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                unlockAudio();
                warmSounds();
                if (needsBriefing()) setBriefing(true);
                else setPhase("play");
              }}
              className="mt-6 rounded-full bg-[#c4a574] px-6 py-3 font-game tracking-[0.12em] text-[#14110c]"
            >
              START THE SHIFT
            </button>
          )}
        </Overlay>
      )}
      {phase === "intro" && briefing && (
        <Briefing
          onDone={() => {
            setBriefing(false);
            setPhase("play");
          }}
        />
      )}

      {phase === "panel" && (
        <Panel
          beat={beat}
          flipped={!!flipped[beat.scenario.id]}
          pulled={!!beat.prop && beat.set === roomSet}
          onChoose={choose}
        />
      )}

      {phase === "wrap" && (
        <Overlay>
          <h2 className="font-display text-3xl">
            That's{" "}
            {shift.kind === "track"
              ? "the track"
              : shift.kind === "ai"
                ? "the AI shift"
                : `${shift.day}`}
            .
          </h2>
          <p className="mt-3 text-[#d8d2c4]">
            Some of tonight is still playing out. Give it a few seconds, or see how it went.
          </p>
          <button
            type="button"
            onClick={() => setPhase("debrief")}
            className="mt-6 rounded-full bg-[#c4a574] px-6 py-3 font-game tracking-[0.12em] text-[#14110c]"
          >
            SEE HOW IT WENT
          </button>
        </Overlay>
      )}

      {phase === "debrief" && (
        <Debrief
          shift={shift}
          picked={picked}
          at={pickedAt.current}
          finds={shiftFinds}
          found={found}
          time={{ ...timing.current }}
          world={world}
          stage={stage}
          onNext={() => finish(null)}
        />
      )}
      {phase === "check" && <Check items={shift.check} onDone={(ratio) => finish(ratio)} />}
      {phase === "result" && result && (
        <Overlay>
          <p className="font-game text-xs tracking-[0.22em] text-[#c4a574]">
            {result.passed ? "SHIFT FILED" : "ALMOST"}
          </p>
          <h2 className="mt-2 font-display text-4xl">{result.score}%</h2>
          <p className="mt-2 text-[#d8d2c4]">
            Decisions on the floor.
            {phaseHadCheck(result)
              ? ` Knowledge check: ${Math.round(result.ratio * 100)}% ${result.passed ? "(passed)" : `(need ${PASS * 100}%)`}.`
              : " Shift filed to your record."}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            {!result.passed && (
              <button
                type="button"
                onClick={() => setPhase("check")}
                className="rounded-full bg-[#c4a574] px-5 py-2.5 font-game tracking-[0.12em] text-[#14110c]"
              >
                RETRY THE CHECK
              </button>
            )}
            <button
              type="button"
              onClick={onExit}
              className="rounded-full border border-white/20 px-5 py-2.5 font-game tracking-[0.12em]"
            >
              BACK TO THE WEEK
            </button>
          </div>
        </Overlay>
      )}
    </div>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#07090e]/80 p-5 backdrop-blur-sm">
      <div className="drc-rise max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/10 bg-[#10141b] p-6 shadow-2xl">
        {children}
      </div>
    </div>
  );
}

function Panel({
  beat,
  flipped,
  pulled,
  onChoose,
}: {
  beat: WeekBeat;
  flipped: boolean;
  pulled: boolean;
  onChoose: (c: WeekChoice) => void;
}) {
  const img = propImage(beat, flipped);
  // The decision's real app screen (Copilot, Outlook, a phone call…), when it has one.
  const screen = screenFor(beat.scenario.id, flipped);
  const tall = beat.prop?.kind === "phone";
  const { prompt } = beat.scenario;
  const choices = useMemo(
    () => runOrder(beat.scenario.choices, (c) => c.id),
    [beat.scenario.choices],
  );
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && zoom) {
        setZoom(false);
        return;
      }
      if ((e.key === "z" || e.key === "Z") && img && pulled) setZoom((v) => !v);
      const n = Number(e.key);
      if (n >= 1 && n <= choices.length) onChoose(choices[n - 1]);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [choices, onChoose, zoom, img, pulled]);
  const question = (
    <div>
      <p className="font-game text-xs tracking-[0.2em] text-[#c4a574]">
        {prompt.who.toUpperCase()} · {prompt.role}
      </p>
      <p className="mt-2 text-lg leading-snug">{prompt.text}</p>
      <div className="mt-4 grid gap-2">
        {choices.map((c, i) => (
          <button
            key={c.id}
            type="button"
            onClick={() => onChoose(c)}
            className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-left hover:border-[#c4a574]/60 hover:bg-white/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#c4a574]"
          >
            <span className="font-game text-sm text-[#c4a574]">{i + 1}</span>
            <span>{c.label}</span>
          </button>
        ))}
      </div>
      {pulled && img && !screen && (
        <button
          type="button"
          onClick={() => setZoom(true)}
          className="mt-3 text-sm text-[#a8a59c] underline-offset-4 hover:text-[#f4f0e6] hover:underline"
        >
          Read it up close <span className="hidden opacity-60 sm:inline">(Z)</span>
        </button>
      )}
    </div>
  );
  if (screen) {
    // The app on screen, big and readable, with the question beside it. Same look in the room and in the course.
    return (
      <div className="absolute inset-0 z-20 flex items-end justify-center bg-[#07090e]/70 p-3 backdrop-blur-[2px] sm:items-center sm:p-6">
        <div
          className={`grid max-h-full w-full gap-4 overflow-y-auto ${screen.kind === "phone" ? "max-w-4xl sm:grid-cols-[minmax(0,320px)_1fr]" : "max-w-[1400px] lg:grid-cols-[minmax(0,1fr)_380px]"} sm:items-center`}
        >
          <div>
            <AppScreen screen={screen} maxHeight={screen.kind === "phone" ? 640 : 720} />
            {screen.kind === "desktop" && (
              <button
                type="button"
                onClick={() => setZoom(true)}
                className="mt-2 text-sm text-[#a8a59c] underline-offset-4 hover:text-[#f4f0e6] hover:underline lg:hidden"
              >
                Read it up close
              </button>
            )}
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#10141b]/95 p-5 shadow-2xl">
            {question}
          </div>
        </div>
        {zoom && (
          // Small screens: the desktop app at a readable size, scrolled sideways, tap the close button to go back.
          <div className="absolute inset-0 z-30 flex flex-col bg-[#07090e]/95">
            <button
              type="button"
              onClick={() => setZoom(false)}
              className="self-end px-4 py-3 text-sm text-[#f4f0e6]"
            >
              Close ✕
            </button>
            <div className="min-h-0 flex-1 overflow-auto px-3 pb-6">
              <div style={{ width: 960 }}>
                <AppScreen screen={screen} />
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }
  if (pulled) {
    // The prop is in the scene now (in hand, or the camera leaned in), so the question sits beside it.
    return (
      <>
        <div className="pointer-events-none absolute inset-0 z-20 flex items-end justify-center p-3 sm:items-center sm:justify-end sm:p-6">
          <div className="drc-rise pointer-events-auto max-h-[52dvh] w-full overflow-y-auto rounded-2xl border border-white/10 bg-[#10141b]/92 p-5 shadow-2xl backdrop-blur-sm sm:max-h-[88dvh] sm:max-w-md">
            {question}
          </div>
        </div>
        {zoom && img && (
          <div
            className="absolute inset-0 z-30 flex items-center justify-center bg-[#07090e]/85 p-4"
            onClick={() => setZoom(false)}
          >
            <img
              src={img}
              alt=""
              className={`rounded-lg border border-white/10 ${tall ? "max-h-[88dvh]" : "max-h-[80dvh] max-w-full object-contain"}`}
            />
          </div>
        )}
      </>
    );
  }
  return (
    <div className="absolute inset-0 z-20 flex items-end justify-center bg-gradient-to-t from-[#07090e] via-[#07090e]/70 to-transparent p-4 sm:items-center">
      <div
        className={`grid w-full max-w-3xl gap-5 rounded-2xl border border-white/10 bg-[#10141b]/95 p-5 shadow-2xl ${img ? (tall ? "sm:grid-cols-[180px_1fr]" : "") : ""}`}
      >
        {img && (
          <img
            src={img}
            alt=""
            className={`rounded-lg border border-white/10 ${tall ? "mx-auto max-h-[32dvh] sm:max-h-[50dvh]" : "max-h-[28dvh] w-full object-contain sm:max-h-[40dvh]"}`}
          />
        )}
        {question}
      </div>
    </div>
  );
}

/**
 * Compiles the room's shaders shortly after it changes (behind the fade between rooms, or under the intro card), the
 * way play draws them, so the first look round a new room doesn't stall. Re-running it for a room already compiled is
 * cheap: three finds every program in its cache.
 */
function RoomWarmup({ room }: { room: string }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    const ids = [300, 1500, 4000].map((ms) =>
      window.setTimeout(() => {
        keepLights(scene);
        compileForPlay(gl, scene, camera).catch(() => undefined);
      }, ms),
    );
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [room, gl, scene, camera]);
  return null;
}

/** m:ss into the shift. */
function clock(sec: number) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function Debrief({
  shift,
  picked,
  at,
  finds,
  found,
  time,
  world,
  stage,
  onNext,
}: {
  world: WorldState;
  stage: ReturnType<typeof stageFor>;
  shift: ShiftDef;
  picked: Record<string, WeekChoice>;
  at: Record<string, number>;
  finds: Find[];
  found: Record<string, true>;
  time: { onTask: number; exploring: number };
  onNext: () => void;
}) {
  const got = finds.filter((f) => found[f.id]);
  return (
    <Overlay>
      <h2 className="font-display text-3xl">Your night</h2>
      <p className="mt-1 text-sm text-[#a8a59c]">
        {shift.beats.filter((b) => picked[b.scenario.id]?.ok).length} of {shift.beats.length} calls
        right. Here's what each one set off.
      </p>
      <ol className="relative mt-5 space-y-6 border-l border-white/15 pl-5">
        {shift.beats.map((b) => {
          const c = picked[b.scenario.id];
          const right = b.scenario.choices.find((x) => x.ok);
          const when = at[b.scenario.id];
          const steps = c ? (b.timeline?.[c.id] ?? []) : [];
          const tone = !c ? "#a8a59c" : c.ok ? "#7fd6a8" : "#ff7a66";
          return (
            <li key={b.scenario.id} className="relative">
              <span
                aria-hidden="true"
                className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full ring-4 ring-[#0b0c10]"
                style={{ background: tone }}
              />
              <p className="font-game text-xs tracking-[0.16em] text-[#a8a59c]">
                {when !== undefined && <span className="mr-2 text-[#c4a574]">{clock(when)}</span>}
                {b.scenario.prompt.who.toUpperCase()}
              </p>
              <p className="mt-1 font-semibold" style={{ color: tone }}>
                {c ? `You: ${c.label}` : "Skipped."}
              </p>
              {steps.length > 0 && (
                <ul className="mt-2 space-y-1.5 border-l border-[#ff7a66]/40 pl-3 text-sm">
                  {steps.map((st, i) => (
                    <li key={i} className={st.flip ? "text-[#ffb3a7]" : "text-[#d8d2c4]"}>
                      {when !== undefined && (
                        <span className="mr-2 font-game text-xs tracking-[0.1em] text-[#a8a59c]">
                          {clock(when + (st.at * PACE) / 1000)}
                        </span>
                      )}
                      <span className="font-semibold">{st.who}:</span> {st.text}
                    </li>
                  ))}
                </ul>
              )}
              {c && <p className="mt-2 text-[15px] text-[#d8d2c4]">{c.debrief}</p>}
              {c && <PlaybookNote scenarioId={b.scenario.id} className="mt-2" />}
              {c && !c.ok && right && (
                <p className="mt-1 text-sm text-[#8fe0b4]">
                  Next time: {right.label.toLowerCase()}.
                </p>
              )}
            </li>
          );
        })}
      </ol>
      <PlaybookRecap className="mt-6" />
      <WeekStory world={world} stage={stage} day={shift.id} />
      <p className="mt-5 text-sm text-[#a8a59c]">
        On the decisions: {minutes(time.onTask)}. Exploring: {minutes(time.exploring)}. Exploring is
        recorded separately and never counts against you.
      </p>
      {finds.length > 0 && (
        <div className="mt-6 rounded-xl border border-[#7fd6a8]/25 bg-[#0d1f18]/60 p-4">
          <p className="font-game text-xs tracking-[0.18em] text-[#8fe0b4]">
            SHARP EYE · {got.length} OF {finds.length}
          </p>
          {got.length ? (
            <ul className="mt-2 space-y-2 text-sm">
              {got.map((f) => (
                <li key={f.id}>
                  <span className="font-semibold">{f.label}.</span> {f.why}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-[#d8d2c4]">
              None spotted this time. There are {finds.length} security slip-ups hidden in tonight's
              rooms. Optional, and they don't count against you.
            </p>
          )}
          {got.length > 0 && got.length < finds.length && (
            <p className="mt-2 text-sm text-[#a8a59c]">
              {finds.length - got.length} still hiding. Play again to find them.
            </p>
          )}
        </div>
      )}
      <button
        type="button"
        onClick={onNext}
        className="mt-6 rounded-full bg-[#c4a574] px-6 py-3 font-game tracking-[0.12em] text-[#14110c]"
      >
        FILE THE SHIFT
      </button>
    </Overlay>
  );
}

/** The week's thread in the debrief: what Monday planted, when it was called in, and what that changed. */
function WeekStory({
  world,
  stage,
  day,
}: {
  world: WorldState;
  stage: ReturnType<typeof stageFor>;
  day: string;
}) {
  if (stage === "clean" || !planted(world)) return null;
  const story = seedStory(world);
  const r = world.reported;
  const when = r
    ? `${r.day.charAt(0).toUpperCase()}${r.day.slice(1)} at ${new Date(r.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
    : null;
  let lines: string[];
  if (r && r.day !== "friday")
    lines = [
      story,
      `You called IT on ${when}. One laptop reimaged, one password reset, and the foothold went nowhere. That call is the whole job.`,
    ];
  else if (day === "friday")
    lines = [
      story,
      r
        ? `You called IT on ${when}, once it had already gone off. Late still helps: it shortens the outage.`
        : "Nobody reported it, so it sat quietly all week and went off tonight.",
      "A call on Tuesday would have meant one reimaged laptop and a password reset, and tonight would have been an ordinary Friday.",
    ];
  else
    lines = [
      story,
      "Something from that night is still in there. Reporting your own slip is the most useful call there is, and it never counts against you.",
    ];
  return (
    <div
      className={`mt-6 rounded-xl border p-4 ${r && r.day !== "friday" ? "border-[#7fd6a8]/25 bg-[#0d1f18]/60" : "border-[#ff7a66]/30 bg-[#2a0f0f]/50"}`}
    >
      <p className="font-game text-xs tracking-[0.18em] text-[#d9bf8f]">YOUR WEEK</p>
      <ul className="mt-2 space-y-1.5 text-sm text-[#ece6da]">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </div>
  );
}

function Check({ items, onDone }: { items: CheckItem[]; onDone: (ratio: number) => void }) {
  const draw = useMemo(
    () =>
      shuffle(items)
        .slice(0, 5)
        .map((q) => ({ ...q, choices: shuffle(q.choices) })),
    [items],
  );
  const [at, setAt] = useState(0);
  const [right, setRight] = useState(0);
  const [shown, setShown] = useState<string | null>(null);
  const q = draw[at];
  const pick = (id: string) => {
    if (shown) return;
    setShown(id);
    const ok = q.choices.find((c) => c.id === id)?.correct;
    if (ok) setRight((r) => r + 1);
  };
  const next = () => {
    if (at + 1 >= draw.length) onDone(right / draw.length);
    else {
      setAt(at + 1);
      setShown(null);
    }
  };
  return (
    <Overlay>
      <p className="font-game text-xs tracking-[0.2em] text-[#c4a574]">
        QUESTION {at + 1} OF {draw.length}
      </p>
      <p className="mt-2 text-lg">{q.prompt}</p>
      <div className="mt-4 grid gap-2">
        {q.choices.map((c) => {
          const state = shown ? (c.correct ? "right" : c.id === shown ? "wrong" : "") : "";
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => pick(c.id)}
              className={`rounded-xl border px-4 py-3 text-left ${
                state === "right"
                  ? "border-[#7fd6a8] bg-[#0d1f18]"
                  : state === "wrong"
                    ? "border-[#ff7a66] bg-[#2a0f0f]"
                    : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
              }`}
            >
              {c.label}
            </button>
          );
        })}
      </div>
      {shown && (
        <button
          type="button"
          onClick={next}
          className="mt-5 rounded-full bg-[#c4a574] px-6 py-3 font-game tracking-[0.12em] text-[#14110c]"
        >
          {at + 1 >= draw.length ? "FINISH" : "NEXT"}
        </button>
      )}
    </Overlay>
  );
}

/** Drag anywhere to look. On touch, the left 40% belongs to the thumb pad. */
function LookLayer({ active }: { active: boolean }) {
  const last = useRef<{ x: number; y: number } | null>(null);
  if (!active) return null;
  return (
    <div
      className="absolute inset-0"
      onPointerDown={(e) => {
        const coarse = window.matchMedia("(pointer: coarse)").matches;
        if (coarse && e.clientX < window.innerWidth * 0.4) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        last.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        if (!last.current) return;
        player.yaw -= (e.clientX - last.current.x) * 0.004;
        player.pitch = Math.max(
          -0.9,
          Math.min(0.6, player.pitch - (e.clientY - last.current.y) * 0.003),
        );
        last.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={() => (last.current = null)}
      onPointerCancel={() => (last.current = null)}
    />
  );
}

/**
 * "Skip the walk ▸": a few seconds into a beat with the gold light still a walk away, a quiet button offers to take you
 * there. Sits where the TALK button goes (it only shows when TALK doesn't).
 */
function SkipButton({ label, spot, onSkip }: { label: string; spot: Spot; onSkip: () => void }) {
  const [show, setShow] = useState(false);
  const t0 = useRef(performance.now());
  useEffect(() => {
    const id = window.setInterval(() => {
      const to = approach(spot);
      const far = Math.hypot(player.x - to.x, player.z - to.z) > 4;
      setShow(far && performance.now() - t0.current > 6000 && !player.paused);
    }, 300);
    return () => window.clearInterval(id);
  }, [spot]);
  if (!show) return null;
  return (
    <button
      type="button"
      onClick={onSkip}
      className="drc-rise group absolute bottom-10 right-6 flex items-center gap-2 rounded-full border border-white/15 bg-[#0c0d0f]/80 px-4 py-2 font-game text-sm tracking-[0.14em] text-[#d9d4c8] backdrop-blur-sm transition-colors hover:border-[#c4a574]/70 hover:text-[#f4f0e6] sm:right-auto sm:bottom-8 sm:left-1/2 sm:-translate-x-1/2"
    >
      <span className="text-[10px] tracking-[0.22em] text-[#8f8b82]">SKIP THE WALK</span>
      <span className="text-[#e8c48a]">{label.toUpperCase()}</span>
      <span aria-hidden="true" className="text-[#e8c48a] transition-transform group-hover:translate-x-0.5">
        ▸
      </span>
    </button>
  );
}

function TouchStick() {
  const [knob, setKnob] = useState<{ x: number; y: number } | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const R = 48;
  const end = () => {
    origin.current = null;
    setKnob(null);
    player.moveX = 0;
    player.moveZ = 0;
  };
  return (
    <div
      className="absolute bottom-6 left-6 h-32 w-32 rounded-full border border-white/15 bg-white/5 [@media(pointer:fine)]:hidden"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const r = e.currentTarget.getBoundingClientRect();
        origin.current = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }}
      onPointerMove={(e) => {
        if (!origin.current) return;
        let x = e.clientX - origin.current.x;
        let y = e.clientY - origin.current.y;
        const len = Math.hypot(x, y);
        if (len > R) {
          x = (x / len) * R;
          y = (y / len) * R;
        }
        setKnob({ x, y });
        // A small dead zone (a resting thumb doesn't creep), then the full range: half a push is half pace.
        const r = Math.hypot(x, y) / R;
        const dead = 0.14;
        const k = r < dead ? 0 : (r - dead) / ((1 - dead) * r);
        player.moveX = (x / R) * k;
        player.moveZ = (y / R) * k;
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div
        className="absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/25"
        style={
          knob
            ? { transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))` }
            : undefined
        }
      />
    </div>
  );
}

function minutes(sec: number) {
  if (sec < 60) return `${Math.max(0, Math.round(sec))} s`;
  return `${Math.round(sec / 60)} min`;
}

type ShiftSave = {
  runId: string;
  index: number;
  picked: Record<string, string>;
  flipped: Record<string, boolean>;
  found: Record<string, true>;
  onTask: number;
  exploring: number;
  at?: Record<string, number>;
};

/**
 * Keeps the gold beam findable: a pin over it while it's on screen, and pinned to the screen's edge (pointing the way)
 * when it's off to the side or behind you, with the distance. Same as Monday's.
 */
function Waypoint({ label }: { label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const dist = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    let id = 0;
    const last = { op: "", x: -1, y: -1, m: -1, edge: "-" };
    const tick = () => {
      const el = ref.current;
      if (el) {
        // Steps aside up close (the gold glow says where) and while a title or a reaction is up in the world.
        if (!beacon.on || beacon.dist < 1.6 || slotBusy.main || slotBusy.callout) {
          if (last.op !== "0") el.style.opacity = last.op = "0";
        } else {
          if (last.op !== "1") el.style.opacity = last.op = "1";
          let x = beacon.sx;
          let y = beacon.sy;
          if (beacon.behind) {
            x = 1 - x;
            y = 0.86;
          }
          const edge = beacon.behind || x < 0.1 || x > 0.9 || y < 0.14 || y > 0.82;
          x = Math.min(0.9, Math.max(0.1, x));
          y = Math.min(0.82, Math.max(0.14, y));
          // Only write what changed (each style write costs a style recalc).
          const qx = Math.round(x * 1000);
          const qy = Math.round(y * 1000);
          if (qx !== last.x || qy !== last.y) {
            last.x = qx;
            last.y = qy;
            el.style.left = `${qx / 10}%`;
            el.style.top = `${qy / 10}%`;
          }
          const edgeName = edge
            ? x <= 0.1
              ? "left"
              : x >= 0.9
                ? "right"
                : beacon.behind || y >= 0.82
                  ? "down"
                  : "up"
            : "";
          if (edgeName !== last.edge) el.dataset.edge = last.edge = edgeName;
          const m = Math.round(beacon.dist);
          if (dist.current && m !== last.m) {
            last.m = m;
            dist.current.textContent = `${m} m`;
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
      className="waypoint pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full text-center"
      style={{ opacity: 0 }}
    >
      <span className="waypoint-arrow" aria-hidden="true" />
      <div className="mx-auto h-7 w-px bg-[#c4a574]" />
      <div className="mx-auto -mt-px h-1.5 w-1.5 rounded-full bg-[#c4a574]" />
      <p className="mt-1.5 font-game text-[11px] tracking-[0.2em] text-[#c4a574] [text-shadow:0_1px_6px_rgba(0,0,0,0.9)]">
        {label.toUpperCase()}
      </p>
      <p ref={dist} className="font-display text-sm tabular-nums text-[#f4f0e6]" />
    </div>
  );
}
