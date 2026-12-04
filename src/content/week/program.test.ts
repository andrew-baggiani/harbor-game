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
