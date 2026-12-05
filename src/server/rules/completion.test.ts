import { test } from "node:test";
import assert from "node:assert/strict";
import { missingDecisions, scoreSort } from "./completion.ts";

const REQ = ["MON-01", "MON-02", "MON-03"];

test("a bare completion (no decisions) is missing every beat", () => {
  assert.deepEqual(missingDecisions(REQ, []), REQ);
});

test("a run with every beat decided is complete; extra or repeated ids don't matter", () => {
  assert.deepEqual(missingDecisions(REQ, ["MON-03", "MON-01", "MON-02", "MON-02", "OTHER"]), []);
});

test("one beat short still fails", () => {
  assert.deepEqual(missingDecisions(REQ, ["MON-01", "MON-03"]), ["MON-02"]);
});

const DECK = Array.from({ length: 20 }, (_, i) => ({ id: `s${i}`, risky: i % 2 === 0 }));

test("sort: 16 right answers pass, 12 of 16 don't", () => {
  const all = DECK.slice(0, 16).map((d) => ({ id: d.id, risky: d.risky }));
  assert.equal(scoreSort(all, DECK).passed, true);
  const some = DECK.slice(0, 16).map((d, i) => ({ id: d.id, risky: i < 12 ? d.risky : !d.risky }));
  assert.equal(scoreSort(some, DECK).passed, false);
});

test("sort: duplicates, unknown ids, junk and empty payloads don't count", () => {
  const dup = Array.from({ length: 16 }, () => ({ id: "s0", risky: true }));
  assert.equal(scoreSort(dup, DECK).passed, false);
  assert.equal(scoreSort([{ id: "nope", risky: true }], DECK).passed, false);
  assert.equal(scoreSort(undefined, DECK).passed, false);
  assert.equal(scoreSort("x", DECK).passed, false);
  assert.equal(scoreSort([{ id: "s0", risky: "yes" }], DECK).answered, 0);
});

test("sort: more answers than a deck holds is refused", () => {
  const all = DECK.map((d) => ({ id: d.id, risky: d.risky }));
  assert.equal(scoreSort(all, DECK).passed, false);
});
