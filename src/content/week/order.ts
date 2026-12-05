/**
 * The order shifts unlock in, for every learner: Monday through Sunday, then the two AI shifts. A shift opens once
 * every shift before it is finished (passed, in either the game or the click-through); a shift you've already
 * finished stays open for replays. Role tracks open after Monday, since an admin assigns them to particular people.
 * The monthly reminder is always open.
 *
 * Read on the server (a completion for a locked shift is refused) and in the browser (the week page and the gates).
 * Admins, partners and the owner skip it: they need to see every shift to set up and demo the training.
 */
export const SHIFT_ORDER = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "ai", "agents"] as const;

const DAY_NAME: Record<string, string> = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
  ai: "AI at work",
  agents: "AI agents",
  "monday-express": "Monday Express",
  newhire: "New-hire shift",
};

export function shiftName(id: string): string {
  return DAY_NAME[id] ?? id;
}

/** needs: the first unfinished shift before this one (where to go); after: the shift right before it (what to say). */
export type Lock = { open: true } | { open: false; needs: string; after: string };

export function lockFor(id: string, done: Iterable<string>): Lock {
  const finished = new Set(done);
  if (finished.has(id) || id === "reminder") return { open: true };
  if (id.startsWith("track-")) return finished.has("monday") ? { open: true } : { open: false, needs: "monday", after: "monday" };
  const at = (SHIFT_ORDER as readonly string[]).indexOf(id);
  if (at < 0) return { open: true };
  const missing = SHIFT_ORDER.slice(0, at).find((s) => !finished.has(s));
  return missing ? { open: false, needs: missing, after: SHIFT_ORDER[at - 1]! } : { open: true };
}

/** The first shift this learner hasn't finished yet: where "continue" goes. */
export function nextShift(done: Iterable<string>): string | null {
  const finished = new Set(done);
  return SHIFT_ORDER.find((s) => !finished.has(s)) ?? null;
}

/**
 * Rough minutes per shift in the 3D game: Monday's nine decisions run about twenty minutes, so about two minutes a
 * decision with the walking, plus the short knowledge check. The click-through runs about 60% of this. Estimates,
 * shown to learners and buyers; the real time per person is in each completion record.
 */
export const MINUTES: Record<string, number> = {
  monday: 20,
  tuesday: 12,
  wednesday: 10,
  thursday: 12,
  friday: 10,
  saturday: 12,
  sunday: 2,
  ai: 18,
  agents: 16,
  // Packages (src/content/week/packages.ts): Monday Express is five of Monday's nine decisions with a short walk;
  // the new-hire shift is four week beats.
  "monday-express": 15,
  newhire: 10,
  "track-admin": 12,
  "track-finance": 10,
  "track-helpdesk": 10,
};

export function minutesFor(id: string, mode: "game" | "course" = "game"): number {
  const m = MINUTES[id] ?? 10;
  return mode === "course" && id !== "sunday" ? Math.max(2, Math.round(m * 0.6)) : m;
}

/** The whole required week (not the role tracks), in minutes. */
export function weekMinutes(mode: "game" | "course" = "game"): number {
  return SHIFT_ORDER.reduce((sum, id) => sum + minutesFor(id, mode), 0);
}
