import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanProgram, DEFAULT_PROGRAM, programDone, programDue, programLock, schedule, withAddons } from "./program.ts";

const DAY = 86_400_000;
const T0 = Date.UTC(2027, 0, 4);

test("core is always in, order follows the week, unknown ids drop", () => {
  const p = cleanProgram({ shifts: ["agents", "bogus", "monday"], pace: "weekly", windowDays: 3 });
  assert.deepEqual(p.shifts, ["monday", "tuesday", "wednesday", "thursday", "friday", "agents"]);
  assert.equal(p.windowDays, 7);
});

test("default: weekend and AI at work on, agents off, monthly", () => {
  assert.deepEqual(DEFAULT_PROGRAM.shifts.includes("ai"), true);
  assert.deepEqual(DEFAULT_PROGRAM.shifts.includes("agents"), false);
  assert.equal(DEFAULT_PROGRAM.pace, "monthly");
});

test("add-ons toggle whole blocks", () => {
  const p = withAddons(DEFAULT_PROGRAM, ["agents"]);
  assert.deepEqual(p.shifts, ["monday", "tuesday", "wednesday", "thursday", "friday", "agents"]);
});

test("monthly opens one shift every 30 days", () => {
  const s = schedule(cleanProgram({ pace: "monthly", shifts: [] }), T0);
  assert.equal(s[1]!.opensAt, T0 + 30 * DAY);
  assert.equal(s[1]!.dueAt, T0 + 60 * DAY);
});

test("sprint: all open now, due at the window or a fixed date", () => {
  const p = cleanProgram({ pace: "sprint", windowDays: 21, shifts: [] });
  assert.equal(programDue(p, T0), T0 + 21 * DAY);
  const fixed = cleanProgram({ pace: "sprint", dueAt: T0 + 5 * DAY, shifts: [] });
  assert.equal(programDue(fixed, T0), T0 + 5 * DAY);
});

test("weekly: the next shift waits for its date even if the last one is done", () => {
  const ctx = { program: cleanProgram({ pace: "weekly", shifts: [] }), start: T0, now: T0 + 2 * DAY };
  const lock = programLock("tuesday", ["monday"], ctx);
  assert.equal(lock.open, false);
  assert.equal("opensAt" in lock && lock.opensAt, T0 + 7 * DAY);
  assert.deepEqual(programLock("tuesday", ["monday"], { ...ctx, now: T0 + 8 * DAY }), { open: true });
});

test("order still holds inside a program", () => {
  const ctx = { program: cleanProgram({ pace: "sprint", shifts: [] }), start: T0, now: T0 };
  assert.deepEqual(programLock("wednesday", ["monday"], ctx), { open: false, needs: "tuesday", after: "tuesday" });
});

test("shifts left out are optional extras after Monday", () => {
  const ctx = { program: cleanProgram({ pace: "sprint", shifts: [] }), start: T0, now: T0 };
  assert.equal(programLock("agents", [], ctx).open, false);
  assert.deepEqual(programLock("agents", ["monday"], ctx), { open: true });
});

test("done means every required shift", () => {
  const p = cleanProgram({ shifts: [] });
  assert.equal(programDone(p, ["monday", "tuesday", "wednesday", "thursday"]), false);
  assert.equal(programDone(p, ["monday", "tuesday", "wednesday", "thursday", "friday"]), true);
});

/* ------------------------------------------------------------------ packages (src/content/week/packages.ts) */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { programFor, programMinutes, cleanExtras } from "./program.ts";
import {
  DRILL_SCENARIOS,
  EXPRESS_BEATS,
  EXPRESS_ID,
  EXPRESS_NEXT,
  EXPRESS_SCENARIOS,
  EXPRESS_VARIANTS,
  FOLLOW_UP_DAYS,
  NEWHIRE_ID,
  NEWHIRE_SCENARIOS,
  PACKAGES,
  PHISHING_LINE,
  phishingKinds,
  scenarioInShift,
} from "./packages.ts";
import { minutesFor, shiftName } from "./order.ts";

/** Every scenario in the content folder, by id (Monday's JSON, the week's drafts and tracks). */
function contentScenarios(): Map<string, { id: string; beat?: string; next?: string; controls?: Record<string, string[]>; choices?: { id: string; score: number }[]; variants?: unknown[] }> {
  const root = new URL("../", import.meta.url).pathname;
  const out = new Map();
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith(".json") && !f.includes("-v2")) {
        const j = JSON.parse(readFileSync(p, "utf8"));
        for (const s of Array.isArray(j) ? j : [j]) if (s && typeof s.id === "string" && s.controls) out.set(s.id, s);
      }
    }
  };
  walk(root);
  return out;
}
const SC = contentScenarios();
/** Tracks and the AI shifts define their scenarios in TypeScript (with `@/` imports), so look for the id there. */
const TS_SOURCE = ["tracks.ts", "ai.ts", "agents.ts", "weekend.ts"].map((f) => readFileSync(new URL(`./${f}`, import.meta.url), "utf8")).join("\n");
const exists = (id: string) => SC.has(id) || new RegExp(`id: "${id}"`).test(TS_SOURCE);

test("existing programs (no package saved) stay Night Week, unchanged", () => {
  const p = cleanProgram({ shifts: ["agents"], pace: "weekly", windowDays: 14 });
  assert.equal(p.package, "week");
  assert.deepEqual(p.shifts, ["monday", "tuesday", "wednesday", "thursday", "friday", "agents"]);
  assert.deepEqual(DEFAULT_PROGRAM.package, "week");
  assert.deepEqual(p.extras, { newHire: false, drills: false, newHireSince: null });
});

test("Short Shift requires only Monday Express, due within the window", () => {
  const p = cleanProgram({ package: "short", shifts: ["tuesday", "ai"], windowDays: 21 });
  assert.deepEqual(p.shifts, [EXPRESS_ID]);
  assert.deepEqual(schedule(p, T0), [{ id: EXPRESS_ID, opensAt: T0, dueAt: T0 + 21 * DAY }]);
  assert.equal(programMinutes(p), 15);
  assert.equal(shiftName(EXPRESS_ID), "Monday Express");
  assert.equal(programDone(p, [EXPRESS_ID]), true);
  assert.equal(programDone(p, ["monday"]), false);
});

test("Full Shift: Monday now, the follow-up about six months later, ~30 minutes", () => {
  const p = cleanProgram({ package: "full", windowDays: 28 });
  assert.deepEqual(p.shifts, ["monday", "tuesday"]);
  const s = schedule(p, T0);
  assert.equal(s[0]!.opensAt, T0);
  assert.equal(s[1]!.opensAt, T0 + FOLLOW_UP_DAYS * DAY);
  assert.equal(s[1]!.dueAt, T0 + (FOLLOW_UP_DAYS + 28) * DAY);
  assert.ok(programMinutes(p) >= 28 && programMinutes(p) <= 35, `${programMinutes(p)} min`);
  const lock = programLock("tuesday", ["monday"], { program: p, start: T0, now: T0 + 10 * DAY });
  assert.equal(lock.open, false);
  assert.equal("opensAt" in lock && lock.opensAt, T0 + FOLLOW_UP_DAYS * DAY);
});

test("Night Week is today's program: 45 minutes and up", () => {
  assert.ok(programMinutes(DEFAULT_PROGRAM) >= 45);
  assert.equal(programMinutes(cleanProgram({ package: "short" })) < programMinutes(cleanProgram({ package: "full" })), true);
});

test("a fixed due date is Night Week's sprint only", () => {
  assert.equal(cleanProgram({ package: "short", pace: "sprint", dueAt: T0 }).dueAt, null);
  assert.equal(cleanProgram({ package: "week", pace: "sprint", dueAt: T0 }).dueAt, T0);
});

test("Monday Express done opens the optional extras, like Monday", () => {
  const ctx = { program: cleanProgram({ package: "short" }), start: T0, now: T0 };
  assert.equal(programLock("monday", [], ctx).open, true);
  assert.deepEqual(programLock("tuesday", [], ctx), { open: false, needs: EXPRESS_ID, after: EXPRESS_ID });
  assert.deepEqual(programLock("tuesday", [EXPRESS_ID], ctx), { open: true });
});

test("new-hire shift: first, due in a week, only for people enrolled after it was switched on", () => {
  const on = cleanProgram({ package: "full", extras: { newHire: true, drills: false, newHireSince: T0 } });
  assert.deepEqual(programFor(on, T0 - DAY).shifts, ["monday", "tuesday"]);
  const mine = programFor(on, T0 + DAY);
  assert.deepEqual(mine.shifts, [NEWHIRE_ID, "monday", "tuesday"]);
  assert.deepEqual(schedule(mine, T0 + DAY)[0], { id: NEWHIRE_ID, opensAt: T0 + DAY, dueAt: T0 + 8 * DAY });
  assert.equal(schedule(mine, T0 + DAY)[2]!.opensAt, T0 + DAY + FOLLOW_UP_DAYS * DAY);
  assert.equal(programLock("monday", [], { program: mine, start: T0 + DAY, now: T0 + DAY }).open, false);
  assert.equal(programLock("monday", [NEWHIRE_ID], { program: mine, start: T0 + DAY, now: T0 + DAY }).open, true);
  assert.equal(programDone(mine, ["monday", "tuesday"]), false);
  assert.equal(minutesFor(NEWHIRE_ID), 10);
  // Cleaning never stores the per-person shift.
  assert.deepEqual(cleanProgram(mine).shifts, ["monday", "tuesday"]);
  // Weekly Night Week keeps its own weekly steps after the new-hire shift.
  const wk = programFor(cleanProgram({ pace: "weekly", shifts: [], extras: { newHire: true, drills: false } }), T0);
  assert.equal(schedule(wk, T0)[2]!.opensAt, T0 + 7 * DAY);
  assert.equal(cleanExtras({ newHire: false, newHireSince: 5 }).newHireSince, null);
});

test("Monday Express: five of Monday's beats, in Monday's order, with their answers, scoring and controls", () => {
  assert.equal(EXPRESS_SCENARIOS.length, 5);
  const beats = EXPRESS_SCENARIOS.map((id) => SC.get(id)?.beat);
  assert.deepEqual(beats, [...EXPRESS_BEATS]);
  for (const id of EXPRESS_SCENARIOS) {
    const s = SC.get(id)!;
    assert.ok(s.choices!.some((c) => c.score === 100), `${id} keeps a full-credit choice`);
    assert.ok(Object.values(s.controls!).flat().length > 0, `${id} keeps its control mapping`);
  }
  // Each express beat's next is where Monday's own chain lands once the skipped beats are taken out.
  const byBeat = new Map([...SC.values()].filter((s) => s.id.startsWith("MON-") && s.beat).map((s) => [s.beat!, s]));
  for (const beat of EXPRESS_BEATS) {
    let next = byBeat.get(beat)!.next!;
    while (byBeat.has(next) && !(EXPRESS_BEATS as readonly string[]).includes(next)) next = byBeat.get(next)!.next!;
    // door's next is the lobby, which isn't a decision.
    assert.equal(EXPRESS_NEXT[beat], next === "cleandesk" ? "down" : next, `after ${beat}`);
  }
  assert.ok(EXPRESS_VARIANTS["MON-02-phishing"] === 0);
  assert.ok(minutesFor(EXPRESS_ID) <= 15 && minutesFor(EXPRESS_ID, "course") <= 10);
});

test("phishing and email fraud are covered in every package", () => {
  assert.equal(PHISHING_LINE, "Phishing and email fraud: covered");
  for (const p of PACKAGES) {
    const kinds = phishingKinds(p.id);
    assert.ok(kinds.has("email-lure"), `${p.name}: a lookalike-sender or credential-phish email`);
    assert.ok(kinds.has("payment-email"), `${p.name}: a payment or bank-change (BEC) email`);
    assert.ok(p.phishing.length >= 2, `${p.name}: at least two phishing decisions`);
    assert.ok(p.includes.some((l) => /phishing/i.test(l)), `${p.name} says so`);
    const required = cleanProgram({ package: p.id }).shifts;
    for (const item of p.phishing) {
      assert.ok(SC.has(item.scenario), `${item.scenario} exists`);
      assert.ok(required.includes(item.shift), `${p.name}: ${item.scenario} is in a required shift (${item.shift})`);
      if (item.shift === EXPRESS_ID) assert.ok(scenarioInShift(EXPRESS_ID, item.scenario));
    }
  }
  // Short Shift's inbox is pinned to the lookalike CFO's payment request (variant 0 is the gift-card phish).
  assert.equal(phishingKinds("short").has("payment-email"), true);
});

test("new-hire and drill scenarios exist; cuts only claim their own scenarios", () => {
  for (const id of [...NEWHIRE_SCENARIOS, ...DRILL_SCENARIOS]) assert.ok(exists(id), `${id} exists`);
  assert.equal(scenarioInShift(NEWHIRE_ID, "TUE-04-badge"), true);
  assert.equal(scenarioInShift(EXPRESS_ID, "MON-03-vishing-mfa"), false);
  assert.equal(scenarioInShift("drill", "TUE-01-invoice"), true);
  assert.equal(scenarioInShift("tuesday", "TUE-01-invoice"), false);
});
