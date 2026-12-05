import { SHIFT_ORDER, lockFor, minutesFor, type Lock } from "./order.ts";
import { DEFAULT_PACKAGE, EXPRESS_ID, FOLLOW_UP, FOLLOW_UP_DAYS, NEWHIRE_DAYS, NEWHIRE_ID, isPackage, type PackageId } from "./packages.ts";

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
/**
 * Add-ons for any package (src/content/week/packages.ts). newHireSince: when the new-hire shift was switched on;
 * it's required for people enrolled from then on.
 */
export type Extras = { newHire: boolean; drills: boolean; newHireSince?: number | null };
/**
 * package: Short Shift (Monday Express), Full Shift (Monday plus a follow-up later in the year) or Night Week
 * (the shifts and pace below, as before packages). Programs saved before packages read as Night Week.
 */
export type Program = { shifts: string[]; pace: Pace; windowDays: number; dueAt?: number | null; package: PackageId; extras: Extras };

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

export const DEFAULT_PROGRAM: Program = {
  shifts: [...CORE, "saturday", "sunday", "ai"],
  pace: "monthly",
  windowDays: 28,
  package: DEFAULT_PACKAGE,
  extras: { newHire: false, drills: false },
};

const DAY = 86_400_000;

/** The shifts a package requires. Night Week: core always in, everything in week order, nothing unknown. */
export function packageShifts(pkg: PackageId, wanted?: string[] | null): string[] {
  if (pkg === "short") return [EXPRESS_ID];
  if (pkg === "full") return ["monday", FOLLOW_UP];
  const want = new Set([...(wanted ?? DEFAULT_PROGRAM.shifts), ...CORE]);
  return SHIFT_ORDER.filter((s) => want.has(s));
}

export function cleanExtras(e: Partial<Extras> | null | undefined): Extras {
  const newHire = !!e?.newHire;
  const since = Number(e?.newHireSince);
  return { newHire, drills: !!e?.drills, newHireSince: newHire && Number.isFinite(since) && since > 0 ? since : null };
}

/** A program as stored and shown: the package decides the required shifts; pace and fixed dates are Night Week's. */
export function cleanProgram(p: Partial<Program> | null | undefined): Program {
  const pkg: PackageId = isPackage(p?.package) ? p.package : DEFAULT_PROGRAM.package;
  const shifts = packageShifts(pkg, p?.shifts);
  const pace: Pace = p?.pace === "sprint" || p?.pace === "weekly" || p?.pace === "monthly" ? p.pace : DEFAULT_PROGRAM.pace;
  const windowDays = Math.min(120, Math.max(7, Math.round(Number(p?.windowDays) || DEFAULT_PROGRAM.windowDays)));
  const dueAt = pkg === "week" && pace === "sprint" && p?.dueAt && Number.isFinite(p.dueAt) ? p.dueAt : null;
  return { shifts, pace, windowDays, dueAt, package: pkg, extras: cleanExtras(p?.extras) };
}

/**
 * The program as one person sees it: with the new-hire add-on on, anyone enrolled since it was switched on gets the
 * new-hire shift first. Not cleaned again afterwards (cleaning drops it).
 */
export function programFor(p: Program, start: number): Program {
  if (!p.extras?.newHire || p.shifts.includes(NEWHIRE_ID)) return p;
  if (start < (p.extras.newHireSince ?? 0)) return p;
  return { ...p, shifts: [NEWHIRE_ID, ...p.shifts] };
}

export function addonsOn(p: Program): AddonId[] {
  if (p.package && p.package !== "week") return [];
  return ADDONS.filter((a) => a.shifts.every((s) => p.shifts.includes(s))).map((a) => a.id);
}

export function withAddons(p: Program, on: AddonId[]): Program {
  const shifts = new Set<string>(CORE);
  for (const a of ADDONS) if (on.includes(a.id)) for (const s of a.shifts) shifts.add(s);
  return cleanProgram({ ...p, shifts: [...shifts] });
}

export type Slot = { id: string; opensAt: number; dueAt: number };

/**
 * When each required shift opens and is due, for someone who joined at `start`. Night Week follows its pace. Short
 * and Full Shift: each person has the window to finish; Full Shift's follow-up opens about six months in. The
 * new-hire shift, when someone has it, opens straight away and is due within a week.
 */
export function schedule(p: Program, start: number): Slot[] {
  const slots: Slot[] = [];
  if (p.shifts.includes(NEWHIRE_ID)) slots.push({ id: NEWHIRE_ID, opensAt: start, dueAt: start + NEWHIRE_DAYS * DAY });
  const rest = p.shifts.filter((id) => id !== NEWHIRE_ID);
  rest.forEach((id, i) => {
    if (p.package === "short" || p.package === "full") {
      const opensAt = start + i * FOLLOW_UP_DAYS * DAY;
      slots.push({ id, opensAt, dueAt: opensAt + p.windowDays * DAY });
      return;
    }
    if (p.pace === "sprint") return slots.push({ id, opensAt: start, dueAt: p.dueAt ?? start + p.windowDays * DAY });
    const step = (p.pace === "weekly" ? 7 : 30) * DAY;
    slots.push({ id, opensAt: start + i * step, dueAt: start + (i + 1) * step });
  });
  return slots;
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
  // Monday Express counts as Monday for opening the optional extras (a Short Shift learner can carry on).
  if (at < 0) return finished.has("monday") || finished.has(EXPRESS_ID) || id === "monday" ? { open: true } : { open: false, needs: program.shifts[0] ?? "monday", after: program.shifts[0] ?? "monday" };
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
