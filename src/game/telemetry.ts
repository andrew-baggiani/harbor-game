import { noteChoice } from "@/game/world";
import { playOrg } from "@/game/playOrg";

// Sends the learner's scored choices to the org's decision log. Only runs for signed-in learners;
// anonymous play never leaves the browser. The server scores the choice from scenario content.
let learner: Promise<boolean> | null = null;
/** The org this play is filed under (from /api/me, honoring the org picked in the portal). */
let orgId: string | null = null;
// Made on first use: Workers forbid random values at module scope during server render.
let runId = "";

function newRun() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Call once when the game mounts. Caches whether a learner session exists. */
export function checkLearner(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  const picked = playOrg();
  learner ??= fetch(`/api/me${picked ? `?org=${encodeURIComponent(picked)}` : ""}`, { credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : null))
    .then((me: { learnerOrg?: string | null } | null) => {
      orgId = me?.learnerOrg ?? null;
      return !!me?.learnerOrg;
    })
    .catch(() => false);
  return learner;
}

// Requests go out one after another: a shift's completion only counts once the server holds every decision of the
// run, so it must never overtake the last decision on the wire.
let queue: Promise<unknown> = Promise.resolve();

function send(body: Record<string, unknown>) {
  if (!learner) return;
  const payload = JSON.stringify({ runId: (runId ||= newRun()), ...body });
  const gate = learner;
  queue = queue.then(() =>
    gate.then((ok) => {
      if (!ok) return;
      return fetch("/api/events", {
        method: "POST",
        keepalive: true,
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: orgId ? JSON.stringify({ ...JSON.parse(payload), orgId }) : payload,
      }).catch(() => {});
    }),
  );
}

/** shift: when a cut of another shift is playing (Monday Express, the new-hire shift, a drill), record it there. */
export function logDecision(choiceId: string, shift?: string) {
  // Keep this browser's copy of the week in step; the server applies the same rule to its record.
  noteChoice(choiceId, (runId ||= newRun()));
  send({ choiceId, ...(shift ? { shift } : {}) });
}

/** Seconds spent on the decisions vs. exploring (toys, finds, wandering), and finds spotted. */
export type ShiftTiming = { onTask: number; exploring: number; finds: number; findsTotal: number; /** How it was taken: the 3D game or the click-through course. */ mode?: "game" | "course" };

export function logShiftComplete(shift = "monday", timing?: ShiftTiming, sort?: { id: string; risky: boolean }[]) {
  send({ complete: true, shift, ...(timing ? { timing } : {}), ...(sort ? { sort } : {}) });
}

/** A replay is a new run: its score stands on its own and the best run counts. */
export function newShiftRun() {
  runId = newRun();
}

/** The current run, for auto-save. */
export function currentRun() {
  return (runId ||= newRun());
}

/** Carry on a saved run, so a resumed shift stays one attempt in the record. */
export function resumeRun(id: string) {
  if (/^[0-9a-f]{24}$/.test(id)) runId = id;
}

/** The org a signed-in learner's play is filed under, or null (anonymous, or not a learner). */
export function learnerOrg(): Promise<string | null> {
  return checkLearner().then((ok) => (ok ? orgId : null));
}
