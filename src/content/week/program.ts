import { SHIFT_ORDER, lockFor, minutesFor, type Lock } from "./order.ts";

/**
 * A client's training program: which shifts it requires and how fast they come. Set by the client's admin, or by
 * the MSP as the default for new clients. Dates are relative to when each person joins, so a new hire gets the same
 * runway as day-one staff.
 *
 * - Sprint: everything due within a window (2–6 weeks), or by a fixed date. Shifts still go in order.
 * - Weekly: one shift opens each week; each is due a week after it opens.
 * - Monthly: one shift a month, about 10–15 minutes, which fills the year.
 *
 * Shifts left out aren't required: they become optional extras, open once Monday is done, and don't count against
 * completion.
 */
export type Pace = "sprint" | "weekly" | "monthly";
export type Program = { shifts: string[]; pace: Pace; windowDays: number; dueAt?: number | null };

export const CORE = ["monday", "tuesday", "wednesday", "thursday", "friday"] as const;

/** Optional blocks an admin can switch on or off. */
export const ADDONS = [
  { id: "weekend", shifts: ["saturday", "sunday"], label: "The weekend", note: "Scams at home and a 90-second sorting game." },
  { id: "ai", shifts: ["ai"], label: "AI at work", note: "Copilot and ChatGPT oversharing, invented answers, AI notetakers, deepfake hires." },
  { id: "agents", shifts: ["agents"], label: "AI agents", note: "When AI logs in, sends, installs and clicks. For teams already using agents." },
] as const;
export type AddonId = (typeof ADDONS)[number]["id"];

export const PACES: { id: Pace; label: string; note: string }[] = [
  { id: "monthly", label: "Monthly", note: "One shift a month. About 10–15 minutes, all year." },
  { id: "weekly", label: "Weekly", note: "One shift a week, each due a week after it opens." },
  { id: "sprint", label: "Sprint", note: "Everything due within a few weeks of joining. Good for audits and onboarding." },
];

export const DEFAULT_PROGRAM: Program = { shifts: [...CORE, "saturday", "sunday", "ai"], pace: "monthly", windowDays: 28 };

const DAY = 86_400_000;

/** Core always in, everything in week order, nothing unknown. */
export function cleanProgram(p: Partial<Program> | null | undefined): Program {
  const want = new Set([...(p?.shifts ?? DEFAULT_PROGRAM.shifts), ...CORE]);
  const shifts = SHIFT_ORDER.filter((s) => want.has(s));
  const pace: Pace = p?.pace === "sprint" || p?.pace === "weekly" || p?.pace === "monthly" ? p.pace : DEFAULT_PROGRAM.pace;
  const windowDays = Math.min(120, Math.max(7, Math.round(Number(p?.windowDays) || DEFAULT_PROGRAM.windowDays)));
  const dueAt = pace === "sprint" && p?.dueAt && Number.isFinite(p.dueAt) ? p.dueAt : null;
  return { shifts, pace, windowDays, dueAt };
}

export function addonsOn(p: Program): AddonId[] {
  return ADDONS.filter((a) => a.shifts.every((s) => p.shifts.includes(s))).map((a) => a.id);
}

export function withAddons(p: Program, on: AddonId[]): Program {
  const shifts = new Set<string>(CORE);
  for (const a of ADDONS) if (on.includes(a.id)) for (const s of a.shifts) shifts.add(s);
  return cleanProgram({ ...p, shifts: [...shifts] });
}

export type Slot = { id: string; opensAt: number; dueAt: number };

/** When each required shift opens and is due, for someone who joined at `start`. */
export function schedule(p: Program, start: number): Slot[] {
  return p.shifts.map((id, i) => {
    if (p.pace === "sprint") return { id, opensAt: start, dueAt: p.dueAt ?? start + p.windowDays * DAY };
    const step = (p.pace === "weekly" ? 7 : 30) * DAY;
    return { id, opensAt: start + i * step, dueAt: start + (i + 1) * step };
  });
}

/** When the whole program is due for someone who joined at `start`. */
export function programDue(p: Program, start: number): number {
  return Math.max(...schedule(p, start).map((s) => s.dueAt));
}

export function programMinutes(p: Program, mode: "game" | "course" = "game"): number {
  return p.shifts.reduce((sum, id) => sum + minutesFor(id, mode), 0);
}

export type ProgramLock = Lock | { open: false; needs: string; after: string; opensAt: number };

/**
 * Is this shift open for this learner? In a program: required shifts go in order and open on their date; shifts
 * left out are optional extras once Monday is done. Without one (a visitor, or before an org sets anything), the
 * plain week order applies.
 */
export function programLock(id: string, done: Iterable<string>, ctx?: { program: Program; start: number; now: number } | null): ProgramLock {
  if (!ctx) return lockFor(id, done);
  const finished = new Set(done);
  if (finished.has(id) || id === "reminder") return { open: true };
  const { program, start, now } = ctx;
  const at = program.shifts.indexOf(id);
  if (at < 0) return finished.has("monday") || id === "monday" ? { open: true } : { open: false, needs: "monday", after: "monday" };
  const missing = program.shifts.slice(0, at).find((s) => !finished.has(s));
  if (missing) return { open: false, needs: missing, after: program.shifts[at - 1]! };
  const slot = schedule(program, start)[at]!;
  if (now < slot.opensAt) return { open: false, needs: id, after: program.shifts[at - 1] ?? id, opensAt: slot.opensAt };
  return { open: true };
}

/** Finished everything the program requires. */
export function programDone(p: Program, done: Iterable<string>): boolean {
  const finished = new Set(done);
  return p.shifts.every((s) => finished.has(s));
}
