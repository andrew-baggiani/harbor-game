import { test } from "node:test";
import assert from "node:assert/strict";
import { safeNext } from "./safe-next.ts";

const F = "/portal";

test("keeps same-site paths with query and hash", () => {
  assert.equal(safeNext("/portal"), "/portal");
  assert.equal(safeNext("/portal?o=o_123&x=1#top"), "/portal?o=o_123&x=1#top");
  assert.equal(safeNext("/week/tuesday"), "/week/tuesday");
  assert.equal(safeNext("/play?next=%2Fportal"), "/play?next=%2Fportal");
  // The MCP OAuth consent screen's return path (src/routes/connect.tsx).
  assert.equal(safeNext("/connect?request=oar_3f2a9c1d7e"), "/connect?request=oar_3f2a9c1d7e");
  assert.equal(safeNext(`/connect?request=${encodeURIComponent("req_a/b+c=")}`), "/connect?request=req_a%2Fb%2Bc%3D");
});

test("falls back on empty or non-path values", () => {
  for (const v of [null, undefined, "", "portal", "https://evil.example/x", "javascript:alert(1)", "http:/evil.example"]) assert.equal(safeNext(v), F, String(v));
});

test("refuses protocol-relative and backslash forms", () => {
  for (const v of ["//evil.example", "///evil.example", "/\\evil.example", "\\\\evil.example", "/\\/evil.example", "\\/evil.example"]) assert.equal(safeNext(v), F, v);
});

test("refuses control characters (tab, newline, CR, NUL, DEL, C1)", () => {
  for (const v of ["/\t/evil.example/phish", "/\n/evil.example", "/\r/evil.example", "/\u0000/evil.example", "/\u007f/evil.example", "/\u0085/evil.example", "/portal\t"]) assert.equal(safeNext(v), F, JSON.stringify(v));
});

test("refuses encoded variants that decode to another origin", () => {
  for (const v of ["/%2F/evil.example", "/%2f%2fevil.example", "/%5Cevil.example", "/%09/evil.example", "/%0a/evil.example", "%2F%2Fevil.example", "/%E0%A4%A"]) assert.equal(safeNext(v), F, v);
});

test("custom fallback", () => {
  assert.equal(safeNext("//x", "/play"), "/play");
});
