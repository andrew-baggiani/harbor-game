import { test } from "node:test";
import assert from "node:assert/strict";
import { allowed, retryAfter, windowOf } from "./ratelimit.ts";

test("windows are fixed and roll over on the boundary", () => {
  assert.equal(windowOf(3_599_999, 3600), 0);
  assert.equal(windowOf(3_600_000, 3600), 1);
});

test("the cap lets exactly `limit` through", () => {
  const limit = 3;
  let n = 0;
  const out: boolean[] = [];
  for (let i = 0; i < 5; i++) {
    const ok = allowed(n, limit);
    out.push(ok);
    if (ok) n++;
  }
  assert.deepEqual(out, [true, true, true, false, false]);
});

test("retry-after points at the end of the window, at least one second", () => {
  assert.equal(retryAfter(0, 60), 60);
  assert.equal(retryAfter(59_500, 60), 1);
  assert.equal(retryAfter(60_000, 60), 60);
});
