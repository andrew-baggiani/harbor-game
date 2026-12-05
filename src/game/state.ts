import { clearSave } from "@/game/save";
import { create } from "zustand";
import { CAR_SPAWN, DESK, DOOR, LAPTOP, MAYA, OFFICE_Y, PRINTER, SPAWN, USB, floorMood } from "@/game/layout";
import { verdict } from "@/game/reactions";
import { showCard, slotBusy, type CardAnchor } from "@/game/cards";
import { focusActive } from "@/game/focus";
import { applyFlag, barkFor, emptyFlags, nextBeat, objectiveFor, panelFor, scoreOf, talkFor, type Beat, type Flags, type Talk, type VoiceKind } from "@/game/story";
import { recordDecision, resetRecord, sealShift, noteVariants } from "@/game/records";
import { rewind, rewindBusy, clearRewind } from "@/game/rewind";
import { choiceOf, currentVariants, fillText, mondayScenarios, pickVariants, variantOf } from "@/game/scenarios";
import { say, sayLineNext } from "@/game/audio";
import { resetFocus } from "@/game/focus";
import { FALLOUT_FROM_CHOICE, addFallout, after, nightLog, resetFallout, flushFallout } from "@/game/fallout";
import { logDecision, logShiftComplete, newShiftRun } from "@/game/telemetry";
import { mondayFindCount } from "@/game/mondayPlay";
import { cutSaveKey, cutShiftId, isExpress } from "@/game/cut";

export type Bark = { who: string; text: string };

type Data = {
  beat: Beat;
  talk: Talk | null;
  bark: Bark | null;
  objective: string;
  prompt: string | null;
  flags: Flags;
  driving: boolean;
  paused: boolean;
  boot: boolean;
  hint: boolean;
  minute: number;
  report: boolean;
  laptopBad: boolean;
  phoneBad: boolean;
  wireSent: boolean;
};

type HarborStore = Data & {
  choose: (id: string) => void;
  setPrompt: (prompt: string | null) => void;
  setDriving: (driving: boolean) => void;
  setPaused: (paused: boolean) => void;
  setBoot: (boot: boolean) => void;
  setHint: (hint: boolean) => void;
  setMinute: (minute: number) => void;
  setBark: (bark: Bark | null) => void;
  openPanel: (id: string) => void;
  finish: () => void;
  reset: () => void;
};

export const world = {
  px: SPAWN.x,
  py: 0,
  pz: SPAWN.z,
  face: SPAWN.yaw,
  camYaw: SPAWN.yaw,
  camPitch: 0.08,
  /** Seconds since the player last turned the camera themselves. */
  lookIdle: 9,
  driving: false,
  carX: CAR_SPAWN.x,
  carZ: CAR_SPAWN.z,
  carYaw: CAR_SPAWN.yaw,
  carSpeed: 0,
  brake: false,
  wheelSteer: 0,
  carRoll: 0,
  doorOpen: 0,
  /** The lobby doors as drawn: eased toward doorOpen (0 shut, 1 open), so they swing instead of snapping. */
  doorT: 0,
  /** Which way the lobby doors swing: 1 into the lobby (coming in from the street), -1 out (leaving). */
  doorDir: 1,
  /** Seconds the open lobby doors have had nobody near them (they close behind you). */
  doorIdle: 0,
  reader: "off" as "off" | "red" | "green",
  badgeOut: 0,
  moving: false,
  /** Seconds on the main path vs. exploring this run (see sim stepTiming). */
  time: { onTask: 0, exploring: 0, lastDist: Infinity },
  speed: 0,
  /** Walking velocity (m/s): eased toward what the stick or keys ask for, so starts and stops aren't instant. */
  vx: 0,
  vz: 0,
  walk: 0,
  guyX: 1.55,
  guyZ: 1.05,
  guyVisible: true,
  guyGone: false,
  fade: 0,
  fadingIn: true,
  bootT: 0,
  transition: null as null | "up" | "down",
  cabShown: false,
  cabY: 0,
  cabZ: -17.36,
  elevDoor: 0,
  ride: "idle" as "idle" | "open" | "board" | "hold" | "shut" | "ride" | "arrive" | "out" | "close",
  rideT: 0,
  /** Seconds the open cab has waited with the player out of reach (it gives up and closes after a while). */
  boardAway: 0,
  /** Walking the player into the middle of the cab after they pressed the floor button from the doorway. */
  cabGlide: false,
  rideDir: "up" as "up" | "down",
  rideMoved: false,
  rideBob: 0,
  callLit: false,
  cabButton: "" as "" | "L" | "14",
  indicator: "L",
  arrow: "" as "" | "up" | "down",
  laneOpen: [0, 0, 0, 0] as number[],
  laneT: [0, 0, 0, 0] as number[],
  laneHold: [0, 0, 0, 0] as number[],
  /** Which way each lane's flaps swing: 1 toward the elevators (badged in from the lobby), -1 toward the lobby (free exit). */
  laneDir: [1, 1, 1, 1] as number[],
  gatePoints: [] as { lane: number; x: number; z: number }[],
  /** The player's right hand reaching for something: weight 0..1 and the world point. */
  reach: { w: 0, x: 0, y: 0, z: 0, t: 0, dur: 0 },
  /** A car the player is opening the door of; they get in when the reach lands. -1 = none. */
  entering: -1,
  callX: 1.5,
  callZ: -16.4,
  pending: "" as "" | "misdirect" | "signin" | "cleandesk",
  quiet: 0,
  buzz: 0,
  updatesScreen: "normal" as "normal" | "warn" | "ticket",
  signinScreen: "dark" as "dark" | "alert" | "secured",
  misdirectScreen: "off" as "off" | "compose" | "sent",
  printouts: false,
  playerSticky: variantOf("MON-09-cleandesk")?.sticky_node === "Beat_CleanDesk_Sticky_Player",
  desk07Note: true,
  lockScreen: false,
  greeted: false,
  ending: false,
  endT: 0,
  interactCd: 0,
  barkT: 0,
  minutes: 8 * 60 + 41,
  camX: SPAWN.x,
  camY: 2.4,
  camZ: SPAWN.z + 6,
  lookX: 0,
  lookY: 0,
  stickX: 0,
  stickY: 0,
  touchRun: false,
  wantInteract: false,
  use: "" as string,
  snap: false,
  choice: 0,
  markerSx: 0.5,
  markerSy: 0.35,
  markerDist: 0,
  markerBehind: false,
  markerOn: false,
  captionWho: "",
  captionText: "",
  captionT: 0,
};

export type FleetCar = { x: number; z: number; yaw: number; color: string; kind: "sedan" | "van" };

const fleetHome: FleetCar[] = [
  { x: CAR_SPAWN.x, z: CAR_SPAWN.z, yaw: CAR_SPAWN.yaw, color: "#1e4a86", kind: "sedan" },
  { x: -43.5, z: -12.8, yaw: -0.55, color: "#6a3024", kind: "van" },
  { x: -9.2, z: -13.4, yaw: 0.18, color: "#1a2420", kind: "sedan" },
  { x: 16.4, z: -6.8, yaw: -0.72, color: "#3a3428", kind: "van" },
  { x: 39.5, z: -12.1, yaw: 0.4, color: "#24161c", kind: "sedan" },
];

export const fleet: FleetCar[] = fleetHome.map((car) => ({ ...car }));

function parkCars() {
  fleetHome.forEach((car, index) => Object.assign(fleet[index], car));
}

export const keys = {
  w: false,
  a: false,
  s: false,
  d: false,
  left: false,
  right: false,
  up: false,
  down: false,
  run: false,
};

const initial: Data = {
  beat: "tower",
  talk: null,
  bark: null,
  objective: objectiveFor("tower"),
  prompt: null,
  flags: emptyFlags(),
  driving: false,
  paused: false,
  boot: true,
  hint: true,
  minute: 8 * 60 + 41,
  report: false,
  laptopBad: false,
  phoneBad: false,
  wireSent: false,
};

export const useHarbor = create<HarborStore>((set, get) => ({
  ...initial,
  choose: (id) => {
    const fallout = FALLOUT_FROM_CHOICE[id];
    if (fallout) addFallout(fallout);
    // Remembered for the flashback, if this call comes back later (rewind.tsx).
    const call = { minute: get().minute, text: "", where: "" };
    for (const sc of mondayScenarios) {
      const c = sc.choices.find((x) => x.id === id);
      if (!c) continue;
      call.text = fillText(c.report, sc);
      call.where = sc.location.replace(/[-_]+/g, " ");
      nightLog.push({ minute: call.minute, kind: "call", who: sc.location, text: call.text, ok: c.ok });
      break;
    }
    let flashed = false;
    // Some mistakes come back later in the shift (docs/MONDAY_V2.md section 5).
    // Each one also raises a world-space callout at its source (the printer, your desk phone), or in front of you
    // when you're nowhere near it.
    const later = (
      voice: string,
      kind: VoiceKind,
      who: string,
      text: string,
      seconds: number,
      cue: { title: string; sub: string; at: { x: number; y: number; z: number }; fx?: string },
    ) =>
      after(seconds, () => {
        nightLog.push({ minute: get().minute, kind: "fallout", who, text });
        world.barkT = 9;
        get().setBark({ who, text });
        sayLineNext(voice, text, kind, who);
        if (world.ending || get().report) return; // flushed at the end: the report tells it
        // Something the room does as it happens (the printer throwing out pages): mondayPlay.ts listens.
        if (cue.fx && typeof window !== "undefined") window.dispatchEvent(new CustomEvent("drc-fallout-fx", { detail: cue.fx }));
        // The first time a call comes back, wind the night back to it for a moment before the consequence lands.
        if (!flashed && call.text && !get().talk && !focusActive()) {
          flashed = true;
          rewind({ fromMinute: get().minute, toMinute: call.minute, line: call.text, where: call.where });
        }
        const near = world.py > 10 && Math.hypot(world.px - cue.at.x, world.pz - cue.at.z) < 20;
        const at: CardAnchor = near ? cue.at : { screenX: 0.28, screenY: 0.3, depth: 7 };
        showCard({
          kind: "fallout",
          kicker: `${seconds} SECONDS LATER`,
          title: cue.title,
          sub: cue.sub,
          at,
          hold: 4.6,
          // Never on top of a title that is already up.
          ready: () => !get().talk && !focusActive() && !slotBusy.main && !rewindBusy(),
          until: () => !!get().talk || focusActive() || !!get().report,
        });
      });
    const phoneAt = { x: DESK.x, y: OFFICE_Y + 2.0, z: DESK.z };
    if (fallout === "usb_plugged") {
      later("v2-fallout-printer", "narrator", "Printer · Floor 14", "The printer by the hot desks wakes up on its own and starts spitting out pages of garbage.", 75, {
        title: "BECAUSE OF THE STICK",
        sub: "THE PRINTER BY THE HOT DESKS",
        at: { x: PRINTER.x, y: OFFICE_Y + 2.15, z: PRINTER.z },
        fx: "printer-pages",
      });
      later("v2-fallout-it", "woman", "IT Service Desk · ext 4100", "We're seeing strange traffic from fourteen. Did anyone plug anything into a laptop up there tonight?", 85, {
        title: "IT SEES THE TRAFFIC",
        sub: "THE STICK YOU PLUGGED IN",
        at: phoneAt,
      });
    }
    if (fallout === "misdirect_sent") {
      later("v2-fallout-misdirect", "man", "Desk phone · outside caller", "Hi, I think someone at your company just emailed me a manifest full of customer names and addresses. I don't work for you. Thought you should know.", 60, {
        title: "THE MANIFEST LANDED",
        sub: "BECAUSE IT WENT TO THE WRONG ADDRESS",
        at: phoneAt,
      });
    }
    if (id === "reception-ok") {
      world.barkT = 6;
      world.captionWho = "June Park · Reception";
      world.captionText = "Straight back, gold doors. Badge in, floor fourteen. Have a good first night.";
      world.captionT = 7;
      say("reception-ok");
      set({
        talk: null,
        bark: { who: "June Park · Reception", text: "Straight back, gold doors. Badge in, floor fourteen." },
        objective: "June Park: elevator at the back. Floor fourteen.",
      });
      return;
    }
    const found = choiceOf(id);
    if (found && !found.choice.ok) floorMood.slips += 1;
    if (found) {
      // The call lands in the world where you made it, once the app or conversation has closed.
      const spot = verdictSpot(get().beat);
      const near = Math.abs(world.py - spot.y) < 6 && Math.hypot(world.px - spot.x, world.pz - spot.z) < 16;
      verdict({
        ok: found.choice.ok,
        echo: !!fallout,
        at: near ? spot : { screenX: 0, screenY: 0.34, depth: 6 },
        minute: Math.floor(world.minutes),
        clear: () => {
          const s = get();
          return !s.talk && !focusActive() && !s.report && !s.paused && !world.ending;
        },
      });
    }
    const flags = applyFlag(get().flags, id);
    recordDecision(id);
    if (found) logDecision(id, isExpress() ? cutShiftId() : undefined);
    const bark = barkFor(id);
    if (found?.choice.then?.length) {
      world.misdirectScreen = "sent";
      world.barkT = 4.5;
      world.minutes += 6;
      say(found.choice.voice ?? id);
      set({
        flags,
        talk: panelFor("misdirect", 2),
        bark,
        minute: Math.floor(world.minutes),
      });
      return;
    }
    const beat = nextBeat(id);
    world.barkT = 5.5;
    world.minutes += 11;
    // One narrator line per decision: the debrief. (The short "You did X" consequence line
    // played first sounded like the narrator answering for the player.)
    say(found?.choice.debrief_voice ?? `debrief-${id}`);
    if (beat === "misdirect") world.pending = "misdirect";
    if (beat === "signin") world.pending = "signin";
    if (beat === "cleandesk") world.pending = "cleandesk";
    if (beat === "updates") world.updatesScreen = "warn";
    if (id === "updates-report") world.updatesScreen = "ticket";
    if (id === "signin-yes" || id === "signin-ignore") world.signinScreen = "dark";
    if (id === "signin-report") world.signinScreen = "secured";
    if (id === "misdirect-check" || id === "misdirect-hide" || id === "misdirect-report") {
      world.misdirectScreen = "off";
      world.printouts = true;
    }
    if (id === "cleandesk-home") world.printouts = false;
    if (id === "cleandesk-lock") world.lockScreen = true;
    if (id === "cleandesk-shred") {
      world.printouts = false;
      world.playerSticky = false;
      world.desk07Note = false;
      world.lockScreen = true;
    }
    set({
      flags,
      beat,
      talk: beat === "door" ? talkFor("door") : null,
      bark,
      objective: objectiveFor(beat),
      laptopBad: id === "usb-plug" || get().laptopBad,
      phoneBad: id === "phone-code" || get().phoneBad,
      wireSent: id === "wire-send" || get().wireSent,
      minute: Math.floor(world.minutes),
    });
    if (id === "door-hold") {
      world.guyGone = false;
      world.doorOpen = 1;
      world.reader = "red";
      world.badgeOut = 1;
    }
    if (id === "door-shut") {
      world.guyGone = false;
      world.doorOpen = 0;
      world.reader = "red";
      world.badgeOut = 0;
    }
  },
  setPrompt: (prompt) => {
    if (get().prompt !== prompt) set({ prompt });
  },
  setDriving: (driving) => {
    if (get().driving !== driving) set({ driving });
  },
  setPaused: (paused) => set({ paused }),
  setBoot: (boot) => set({ boot }),
  setHint: (hint) => {
    if (get().hint !== hint) set({ hint });
  },
  setMinute: (minute) => {
    if (get().minute !== minute) set({ minute });
  },
  setBark: (bark) => set({ bark }),
  openPanel: (id) => {
    const talk = panelFor(id);
    if (talk) set({ talk });
  },
  finish: () => {
    if (get().report) return;
    flushFallout();
    clearSave(cutSaveKey());
    sealShift(get().flags);
    const finds = mondayFindCount();
    logShiftComplete(cutShiftId(), { onTask: world.time.onTask, exploring: world.time.exploring, finds: finds.found, findsTotal: finds.total });
    set({ beat: "done", report: true, objective: objectiveFor("done"), prompt: null, talk: null });
    world.ending = true;
  },
  reset: () => {
    clearRewind();
    resetRecord();
    newShiftRun();
    resetFocus();
    resetFallout();
    world.px = SPAWN.x;
    world.py = 0;
    world.pz = SPAWN.z;
    world.face = SPAWN.yaw;
    world.camYaw = SPAWN.yaw;
    world.camPitch = 0.08;
    world.driving = false;
    world.carX = CAR_SPAWN.x;
    world.carZ = CAR_SPAWN.z;
    world.carYaw = CAR_SPAWN.yaw;
    world.carSpeed = 0;
    world.brake = false;
    world.wheelSteer = 0;
    world.carRoll = 0;
    world.doorOpen = 0;
    world.doorT = 0;
    world.doorDir = 1;
    world.doorIdle = 0;
    world.reader = "off";
    world.badgeOut = 0;
    world.moving = false;
    world.vx = 0;
    world.vz = 0;
    world.time = { onTask: 0, exploring: 0, lastDist: Infinity };
    floorMood.slips = 0;
    world.walk = 0;
    world.guyX = 1.55;
    world.guyZ = 1.05;
    world.guyVisible = true;
    world.guyGone = false;
    world.fade = 0;
    world.fadingIn = true;
    world.bootT = 0;
    world.transition = null;
    world.cabShown = false;
    world.cabY = 0;
    world.cabZ = -17.36;
    world.elevDoor = 0;
    world.ride = "idle";
    world.rideT = 0;
    world.boardAway = 0;
    world.cabGlide = false;
    world.rideDir = "up";
    world.rideMoved = false;
    world.rideBob = 0;
    world.callLit = false;
    world.cabButton = "";
    world.indicator = "L";
    world.arrow = "";
    world.laneOpen = [0, 0, 0, 0];
    world.laneT = [0, 0, 0, 0];
    world.laneHold = [0, 0, 0, 0];
    world.laneDir = [1, 1, 1, 1];
    world.gatePoints = [];
    world.reach.w = 0;
    world.reach.dur = 0;
    world.entering = -1;
    world.pending = "";
    world.quiet = 0;
    world.buzz = 0;
    world.updatesScreen = "normal";
    world.signinScreen = "dark";
    world.misdirectScreen = "off";
    world.printouts = false;
    noteVariants(pickVariants());
    world.playerSticky = variantOf("MON-09-cleandesk")?.sticky_node === "Beat_CleanDesk_Sticky_Player";
    world.desk07Note = true;
    world.lockScreen = false;
    world.greeted = false;
    world.ending = false;
    world.endT = 0;
    world.interactCd = 0;
    world.barkT = 0;
    world.minutes = 8 * 60 + 41;
    world.wantInteract = false;
    world.use = "";
    world.choice = 0;
    world.stickX = 0;
    world.stickY = 0;
    world.touchRun = false;
    parkCars();
    set({ ...initial, flags: emptyFlags() });
  },
}));

/** Where a beat's decision was made, a little above head height: the verdict stamp stands there. */
function verdictSpot(beat: Beat): { x: number; y: number; z: number } {
  const f = OFFICE_Y;
  switch (beat) {
    case "tower":
    case "door":
      // Over the doors, under the HARBOR sign: centre frame from the street, clear of the caption box.
      return { x: DOOR.x + 0.3, y: 2.3, z: DOOR.z + 0.4 };
    case "usb":
      return { x: USB.x, y: f + 1.95, z: USB.z };
    case "updates":
      return { x: LAPTOP.x, y: f + 1.9, z: LAPTOP.z };
    case "maya":
      return { x: MAYA.x, y: f + 2.35, z: MAYA.z };
    case "cleandesk":
      return { x: PRINTER.x, y: f + 2.05, z: PRINTER.z };
    default:
      return { x: DESK.x, y: f + 2.0, z: DESK.z };
  }
}

export function resultOf() {
  return scoreOf(useHarbor.getState().flags);
}

noteVariants(currentVariants());
