import { create } from "zustand";
import {
  DEVICE_START,
  FILES,
  FILE_IDS,
  MISSION_IDS,
  NIGHT_MAIL,
  SLIPS,
  VISITORS,
  cleanIds,
  deviceStep,
  tierOf,
  type BadgeCall,
  type DeviceState,
  type DeviceStep,
  type Fix,
  type MissionId,
  type Outcome,
  type Tier,
} from "@/content/afterhours";
import { DESK, OFFICE_Y } from "@/game/layout";
import { useHarbor, world } from "@/game/state";
import { isExpress } from "@/game/cut";
import { afterHoursEnabled, playbook } from "@/game/playbook";
import { blip } from "@/game/audio";
import { playSfx } from "@/game/sound";
import { learnerOrg } from "@/game/telemetry";

/**
 * After Hours: optional bonus missions on a dark floor 14, offered once Monday (full) is filed.
 *
 * Bonus only, by construction. While it runs, Monday's store keeps `report: true` (so the auto-save, the timing and the
 * story all stay sealed) and nothing here calls Monday's choose/finish or the decision log. The only thing that
 * leaves the browser is a separate night-shift note (POST /api/afterhours) for a signed-in learner.
 */

export type Panel =
  | { kind: "intro" }
  | { kind: "menu" }
  | { kind: "slip"; id: string }
  | { kind: "visitor"; id: string }
  | { kind: "inbox"; open?: string }
  | { kind: "device" }
  | { kind: "file"; id: string };

export type Said = { text: string; outcome: Outcome };

type Burst = { key: number; x: number; y: number; z: number };

type Data = {
  active: boolean;
  /** Has the player been in After Hours this filed run (the offer then reads "Back to After Hours"). */
  visited: boolean;
  panel: Panel | null;
  said: Said | null;
  fixed: Record<string, true>;
  visitors: Record<string, BadgeCall>;
  mail: Record<string, "report" | "leave">;
  device: DeviceState;
  files: Record<string, true>;
  slips: number;
  bursts: Burst[];
  /** performance.now() of the last photo, for the flash. */
  flash: number;
};

const initial: Data = {
  active: false,
  visited: false,
  panel: null,
  said: null,
  fixed: {},
  visitors: {},
  mail: {},
  device: DEVICE_START,
  files: {},
  slips: 0,
  bursts: [],
  flash: 0,
};

export const useAfterHours = create<Data>(() => ({ ...initial }));

/* ------------------------------------------------------------------ progress */

export function missionDone(s: Data, id: MissionId): boolean {
  switch (id) {
    case "sweep":
      return SLIPS.every((x) => s.fixed[x.id]);
    case "badge":
      return VISITORS.every((v) => s.visitors[v.id]);
    case "phish":
      return NIGHT_MAIL.every((m) => (m.phish ? s.mail[m.id] === "report" : s.mail[m.id] !== "report"));
    case "device":
      return s.device.report;
  }
}

export function missionsDone(s: Data = useAfterHours.getState()): MissionId[] {
  return MISSION_IDS.filter((id) => missionDone(s, id));
}

export function filesFound(s: Data = useAfterHours.getState()): string[] {
  return FILES.filter((f) => s.files[f.id]).map((f) => f.id);
}

/** This visit's tier, or the best ever on this browser, whichever is higher. */
export function bestTier(): Tier | null {
  const best = readBest();
  const s = useAfterHours.getState();
  const m = new Set([...best.missions, ...missionsDone(s)]).size;
  const f = new Set([...best.files, ...filesFound(s)]).size;
  return tierOf(m, f);
}

/* ------------------------------------------------------------------ the offer */

/** Monday (full), filed, and the client hasn't switched bonus content off. Never Monday Express. */
export function afterHoursOffered(): boolean {
  return !isExpress() && afterHoursEnabled() && useHarbor.getState().report;
}

export function afterHoursActive(): boolean {
  return useAfterHours.getState().active;
}

/** The player's hands are on a panel: no walking, no Space-to-use. */
export function afterHoursLocked(): boolean {
  const s = useAfterHours.getState();
  return s.active && !!s.panel;
}

let savedMinutes = 0;

export function startAfterHours() {
  if (!afterHoursOffered() || afterHoursActive()) return;
  const s = useAfterHours.getState();
  savedMinutes = world.minutes;
  // Back on 14, beside your own desk, the lights down. Monday's store stays sealed (report stays true).
  world.ending = false;
  world.endT = 0;
  world.driving = false;
  world.ride = "idle";
  world.px = DESK.x + 1.15;
  world.py = OFFICE_Y;
  world.pz = DESK.z - 0.55;
  world.vx = 0;
  world.vz = 0;
  world.face = -Math.PI / 2 + 0.55;
  world.camYaw = world.face;
  world.camPitch = 0.1;
  world.snap = true;
  world.fade = 1;
  world.fadingIn = true;
  world.minutes = 22 * 60 + 40;
  world.wantInteract = false;
  world.stickX = 0;
  world.stickY = 0;
  useHarbor.setState({ prompt: null, talk: null, bark: null, paused: false });
  useAfterHours.setState({ active: true, visited: true, panel: s.visited ? null : { kind: "intro" }, said: null });
  blip(330);
}

/** Clock out: back to the filed report, exactly as it was. */
export function leaveAfterHours() {
  if (!afterHoursActive()) return;
  sync(true);
  useAfterHours.setState({ active: false, panel: null, said: null });
  world.minutes = savedMinutes;
  world.ending = true;
  world.endT = 0;
  world.wantInteract = false;
  useHarbor.setState({ prompt: null, minute: Math.floor(savedMinutes) });
}

/** A new Monday run starts After Hours over (the best tier stays on this browser). */
export function resetAfterHours() {
  useAfterHours.setState({ ...initial });
}

/* ------------------------------------------------------------------ in the world */

export type Spot = { use: string; prompt: string; x: number; y: number; z: number; s: number; r: number };

/** The device sits inside the closet; you deal with it from the doorway. */
export const DEVICE = { x: -1.88, y: OFFICE_Y + 0.42, z: -15.43 };
export const DEVICE_DOOR = { x: -2.3, z: -14.0 };

export function afterHoursSpots(s: Data = useAfterHours.getState()): Spot[] {
  const out: Spot[] = [];
  for (const slip of SLIPS)
    if (!s.fixed[slip.id]) out.push({ use: `ah:slip:${slip.id}`, prompt: `E  ·  ${slip.label}`, x: slip.x, y: slip.y, z: slip.z, s: 0.6, r: 1.9 });
  for (const v of VISITORS)
    if (!s.visitors[v.id]) out.push({ use: `ah:visitor:${v.id}`, prompt: `E  ·  ${v.name} at the elevators`, x: v.x, y: OFFICE_Y + 1.1, z: v.z, s: 1.2, r: 1.8 });
  out.push({ use: "ah:inbox", prompt: missionDone(s, "phish") ? "E  ·  Night inbox (done)" : "E  ·  Night inbox", x: DESK.x - 0.5, y: OFFICE_Y + 1.0, z: DESK.z + 1.25, s: 0.9, r: 2.4 });
  if (!s.device.report) out.push({ use: "ah:device", prompt: "E  ·  Something in the network closet", x: DEVICE.x, y: DEVICE.y, z: DEVICE.z, s: 0.5, r: 1.9 });
  for (const f of FILES) if (!s.files[f.id]) out.push({ use: `ah:file:${f.id}`, prompt: "E  ·  A Dry Run file", x: f.x, y: f.y, z: f.z, s: 0.6, r: 1.5 });
  return out;
}

function distTo(spot: Spot) {
  // The device is reached from the doorway: measure to the door, not through the wall.
  const p = spot.use === "ah:device" ? DEVICE_DOOR : spot;
  return Math.hypot(world.px - p.x, world.pz - p.z);
}

/** The thing within reach the player is facing, as a sim action and its prompt (like mondayNearby). */
export function afterHoursNearby(): Spot | null {
  if (world.py < 40) return null;
  const fx = Math.cos(world.face);
  const fz = Math.sin(world.face);
  let best: Spot | null = null;
  let bestScore = Infinity;
  for (const spot of afterHoursSpots()) {
    const d = distTo(spot);
    if (d >= spot.r) continue;
    const p = spot.use === "ah:device" ? DEVICE : spot;
    const dx = p.x - world.px;
    const dz = p.z - world.pz;
    const dd = Math.hypot(dx, dz);
    const facing = dd < 0.05 ? 1 : (dx * fx + dz * fz) / dd;
    const score = d + 1.4 * (1 - facing);
    if (score < bestScore) {
      bestScore = score;
      best = spot;
    }
  }
  return best;
}

export function afterHoursSpot(use: string): { x: number; y: number; z: number; s: number } | null {
  const s = afterHoursSpots().find((x) => x.use === use);
  return s ? { x: s.x, y: s.y, z: s.z, s: s.s } : null;
}

/** Space / USE on something in reach. */
export function afterHoursUse(use: string) {
  const s = useAfterHours.getState();
  if (!s.active) return;
  const [, kind, id] = use.split(":");
  if (kind === "slip" && SLIPS.some((x) => x.id === id)) open({ kind: "slip", id });
  else if (kind === "visitor" && VISITORS.some((x) => x.id === id)) open({ kind: "visitor", id });
  else if (kind === "inbox") open({ kind: "inbox" });
  else if (kind === "device") open({ kind: "device" });
  else if (kind === "file" && FILES.some((x) => x.id === id)) {
    useAfterHours.setState((st) => ({ files: { ...st.files, [id]: true } }));
    playSfx("sfx-find", 0.6, () => blip(780));
    open({ kind: "file", id });
    sync();
  }
}

function open(panel: Panel) {
  blip(480);
  useAfterHours.setState({ panel, said: null });
}

export function closePanel() {
  useAfterHours.setState({ panel: null, said: null });
  world.wantInteract = false;
  world.interactCd = 0.15;
}

export function openMenu() {
  if (!afterHoursActive()) return;
  useAfterHours.setState({ panel: { kind: "menu" }, said: null });
}

function puff(x: number, y: number, z: number) {
  const key = performance.now() + Math.random();
  useAfterHours.setState((st) => ({ bursts: [...st.bursts.slice(-3), { key, x, y, z }] }));
  window.setTimeout(() => useAfterHours.setState((st) => ({ bursts: st.bursts.filter((b) => b.key !== key) })), 4000);
}

function sound(o: Outcome) {
  if (o === "good") playSfx("sfx-find", 0.5, () => blip(760));
  else blip(o === "ok" ? 520 : 260);
}

/* ------------------------------------------------------------------ the four missions */

export function fixSlip(id: string, fix: Fix) {
  const slip = SLIPS.find((x) => x.id === id);
  const s = useAfterHours.getState();
  if (!slip || s.fixed[id]) return;
  if (fix === slip.fix) {
    useAfterHours.setState({ fixed: { ...s.fixed, [id]: true }, said: { text: slip.right, outcome: "good" } });
    puff(slip.x, slip.y + 0.1, slip.z);
    sound("good");
    sync();
  } else {
    useAfterHours.setState({ said: { text: slip.nudge, outcome: "slip" }, slips: s.slips + 1 });
    sound("slip");
  }
}

export function callVisitor(id: string, call: BadgeCall) {
  const v = VISITORS.find((x) => x.id === id);
  const s = useAfterHours.getState();
  if (!v || s.visitors[id]) return;
  const o = v.outcomes[call];
  useAfterHours.setState({ visitors: { ...s.visitors, [id]: call }, said: { text: o.line, outcome: o.outcome }, slips: s.slips + (o.outcome === "slip" ? 1 : 0) });
  sound(o.outcome);
  sync();
}

export function actOnMail(id: string, act: "report" | "leave") {
  const m = NIGHT_MAIL.find((x) => x.id === id);
  const s = useAfterHours.getState();
  if (!m) return;
  const outcome: Outcome = m.phish === (act === "report") ? "good" : m.phish ? "slip" : "ok";
  const text =
    outcome === "good"
      ? m.tell
      : m.phish
        ? `That one was phish. ${m.tell}`
        : `A false alarm is fine, and Security would rather have it. Still: ${m.tell.charAt(0).toLowerCase()}${m.tell.slice(1)}`;
  useAfterHours.setState({ mail: { ...s.mail, [id]: act }, said: { text, outcome }, slips: s.slips + (outcome === "slip" ? 1 : 0), panel: { kind: "inbox", open: id } });
  sound(outcome);
  sync();
}

/** Undo a mail call (the inbox lets you change your mind; the mission counts the final state). */
export function reopenMail(id: string) {
  const s = useAfterHours.getState();
  const mail = { ...s.mail };
  delete mail[id];
  useAfterHours.setState({ mail, said: null, panel: { kind: "inbox", open: id } });
}

export function deviceAct(step: DeviceStep) {
  const s = useAfterHours.getState();
  const r = deviceStep(s.device, step, playbook());
  useAfterHours.setState({ device: r.state, said: { text: r.line, outcome: r.outcome }, slips: s.slips + (r.outcome === "slip" ? 1 : 0), flash: step === "photo" ? performance.now() : s.flash });
  if (step === "photo") blip(1200);
  else sound(r.outcome);
  sync();
}

/** Number keys pick a panel's options in order (the panels register what each number does). */
export const panelKeys: { pick: ((n: number) => void) | null; single: boolean } = { pick: null, single: false };

/* ------------------------------------------------------------------ the best tier, and the night-shift note */

const BEST_KEY = "drc-afterhours";

export function readBest(): { missions: MissionId[]; files: string[] } {
  if (typeof window === "undefined") return { missions: [], files: [] };
  try {
    const raw = JSON.parse(window.localStorage.getItem(BEST_KEY) ?? "{}") as { missions?: unknown; files?: unknown };
    return { missions: cleanIds(raw.missions, MISSION_IDS), files: cleanIds(raw.files, FILE_IDS) };
  } catch {
    return { missions: [], files: [] };
  }
}

let last = "";
let timer = 0;

/** Keep the best on this browser, and (signed-in learners) send the night-shift note. Debounced; never blocks play. */
function sync(now = false) {
  if (typeof window === "undefined") return;
  const best = readBest();
  const missions = cleanIds([...best.missions, ...missionsDone()], MISSION_IDS);
  const files = cleanIds([...best.files, ...filesFound()], FILE_IDS);
  try {
    window.localStorage.setItem(BEST_KEY, JSON.stringify({ missions, files }));
  } catch {
    /* storage can be unavailable */
  }
  const key = `${missions.join()}|${files.join()}`;
  if (key === last) return;
  window.clearTimeout(timer);
  const send = () => {
    last = key;
    void learnerOrg().then((orgId) => {
      if (!orgId) return;
      return fetch("/api/afterhours", {
        method: "POST",
        keepalive: true,
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orgId, missions, files }),
      }).catch(() => {});
    });
  };
  if (now) send();
  else timer = window.setTimeout(send, 1200);
}

/* ------------------------------------------------------------------ test hook */

if (typeof window !== "undefined") {
  (window as unknown as { __afterHours?: unknown }).__afterHours = {
    state: () => {
      const s = useAfterHours.getState();
      return { active: s.active, panel: s.panel, said: s.said, missions: missionsDone(s), files: filesFound(s), slips: s.slips, tier: bestTier(), offered: afterHoursOffered(), device: s.device };
    },
    start: () => startAfterHours(),
    leave: () => leaveAfterHours(),
    use: (u: string) => afterHoursUse(u),
    close: () => closePanel(),
    fix: (id: string, f: Fix) => fixSlip(id, f),
    visitor: (id: string, c: BadgeCall) => callVisitor(id, c),
    mail: (id: string, a: "report" | "leave") => actOnMail(id, a),
    device: (step: DeviceStep) => deviceAct(step),
    spots: () => afterHoursSpots().map((x) => ({ use: x.use, x: x.x, y: x.y, z: x.z })),
    nearby: () => afterHoursNearby()?.use ?? "",
  };
}
