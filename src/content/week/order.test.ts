import { test } from "node:test";
import assert from "node:assert/strict";
import { lockFor, nextShift } from "./order.ts";

test("only Monday is open on day one", () => {
  assert.deepEqual(lockFor("monday", []), { open: true });
  assert.deepEqual(lockFor("tuesday", []), { open: false, needs: "monday", after: "monday" });
  assert.deepEqual(lockFor("agents", []), { open: false, needs: "monday", after: "ai" });
});

test("shifts open in succession", () => {
  assert.deepEqual(lockFor("tuesday", ["monday"]), { open: true });
  assert.deepEqual(lockFor("wednesday", ["monday"]), { open: false, needs: "tuesday", after: "tuesday" });
  assert.deepEqual(lockFor("ai", ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]), { open: false, needs: "sunday", after: "sunday" });
});

test("a gap anywhere earlier keeps later shifts shut", () => {
  assert.deepEqual(lockFor("friday", ["monday", "tuesday", "thursday"]), { open: false, needs: "wednesday", after: "thursday" });
});

test("finished shifts stay open for replays", () => {
  assert.deepEqual(lockFor("thursday", ["thursday"]), { open: true });
});

test("role tracks open after Monday; the reminder is always open", () => {
  assert.deepEqual(lockFor("track-finance", []), { open: false, needs: "monday", after: "monday" });
  assert.deepEqual(lockFor("track-finance", ["monday"]), { open: true });
  assert.deepEqual(lockFor("reminder", []), { open: true });
});

test("next shift is the first unfinished", () => {
  assert.equal(nextShift([]), "monday");
  assert.equal(nextShift(["monday", "tuesday"]), "wednesday");
  assert.equal(nextShift(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "ai", "agents"]), null);
});
