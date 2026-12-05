import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bearerToken,
  decodeCursor,
  encodeCursor,
  generateApiKey,
  generateWebhookSecret,
  hashApiKey,
  hasScope,
  hmacHex,
  isPrivateAddress,
  isWellFormedKey,
  keyInQuery,
  nextRetryDelayMs,
  page,
  parseLimit,
  parseScopes,
  principalOwnsOrg,
  rateWindow,
  signatureHeader,
  timingSafeEqual,
  validateWebhookUrl,
  verifySignature,
} from "./core.ts";

/* ------------------------------------------------------------------ keys and hashing */

test("keys have the recognizable prefix, are long and random, and well formed", () => {
  const a = generateApiKey();
  const b = generateApiKey();
  assert.match(a.key, /^drc_live_[A-Za-z0-9]{40}$/);
  assert.notEqual(a.key, b.key);
  assert.equal(a.last4, a.key.slice(-4));
  assert.ok(isWellFormedKey(a.key));
  assert.ok(!isWellFormedKey(a.key + "x"));
  assert.ok(!isWellFormedKey("drc_test_" + a.key.slice(9)));
  assert.ok(!isWellFormedKey("sk_live_abc"));
});

test("key hashing is SHA-256 hex, stable, and different per key", async () => {
  const { key } = generateApiKey();
  const h1 = await hashApiKey(key);
  assert.match(h1, /^[0-9a-f]{64}$/);
  assert.equal(h1, await hashApiKey(key));
  assert.notEqual(h1, await hashApiKey(generateApiKey().key));
  assert.ok(!h1.includes(key.slice(9, 20)));
  // Known vector: SHA-256("abc").
  assert.equal(await hashApiKey("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("constant-time comparison", () => {
  assert.ok(timingSafeEqual("abcd", "abcd"));
  assert.ok(!timingSafeEqual("abcd", "abce"));
  assert.ok(!timingSafeEqual("abcd", "abc"));
  assert.ok(!timingSafeEqual("", "a"));
});

test("only the Authorization header carries a key", () => {
  assert.equal(bearerToken("Bearer drc_live_x"), "drc_live_x");
  assert.equal(bearerToken("bearer  drc_live_x"), "drc_live_x");
  assert.equal(bearerToken("Basic abc"), null);
  assert.equal(bearerToken("Bearer"), null);
  assert.equal(bearerToken(null), null);
  assert.ok(keyInQuery(new URL("https://x.example/api/v1/me?api_key=abc")));
  assert.ok(keyInQuery(new URL("https://x.example/api/v1/me?access_token=abc")));
  assert.ok(keyInQuery(new URL("https://x.example/api/v1/me?q=drc_live_abc")));
  assert.ok(!keyInQuery(new URL("https://x.example/api/v1/clients?limit=10&cursor=abc")));
});

/* ------------------------------------------------------------------ scopes and tenancy */

test("scope checks", () => {
  assert.ok(hasScope(["read"], "read"));
  assert.ok(!hasScope(["read"], "write"));
  assert.ok(!hasScope(["read"], "webhooks:write"));
  assert.ok(hasScope(["write"], "webhooks:write"));
  assert.ok(!hasScope(["write"], "read"));
  assert.ok(!hasScope([], "read"));
  assert.deepEqual(parseScopes('["read","admin","write"]'), ["read", "write"]);
  assert.deepEqual(parseScopes("not json"), []);
  assert.deepEqual(parseScopes(null), []);
});

test("a partner key owns only its own client orgs; an org key only its org", () => {
  const partner = { kind: "partner" as const, id: "p_1" };
  const org = { kind: "org" as const, id: "o_1" };
  assert.ok(principalOwnsOrg(partner, { id: "o_9", partner_id: "p_1" }));
  assert.ok(!principalOwnsOrg(partner, { id: "o_9", partner_id: "p_2" }));
  assert.ok(!principalOwnsOrg(partner, { id: "o_9", partner_id: null }));
  assert.ok(!principalOwnsOrg(partner, null));
  assert.ok(principalOwnsOrg(org, { id: "o_1", partner_id: null }));
  assert.ok(!principalOwnsOrg(org, { id: "o_2", partner_id: null }));
  // An org key never reaches sibling orgs through a shared partner.
  assert.ok(!principalOwnsOrg({ kind: "org", id: "p_1" }, { id: "o_9", partner_id: "p_1" }));
});

/* ------------------------------------------------------------------ webhook signing */

test("HMAC-SHA256 matches the RFC 4231 test vector", async () => {
  // RFC 4231 test case 2.
  assert.equal(await hmacHex("Jefe", "what do ya want for nothing?"), "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
});

test("signatures verify, and fail on any change, wrong secret, or an old timestamp", async () => {
  const secret = generateWebhookSecret();
  assert.match(secret, /^whsec_[A-Za-z0-9]{40}$/);
  const body = JSON.stringify({ id: "evt_1", type: "client.completed", created: "2026-12-05T00:00:00.000Z", data: {} });
  const now = Date.UTC(2026, 11, 5, 12);
  const t = Math.floor(now / 1000);
  const header = await signatureHeader(secret, body, t);
  assert.match(header, /^t=\d+,v1=[0-9a-f]{64}$/);
  assert.ok(await verifySignature(header, body, secret, { now }));
  assert.ok(!(await verifySignature(header, body + " ", secret, { now })));
  assert.ok(!(await verifySignature(header, body, generateWebhookSecret(), { now })));
  assert.ok(!(await verifySignature(header, body, secret, { now: now + 301_000 })));
  assert.ok(await verifySignature(header, body, secret, { now: now + 299_000 }));
  assert.ok(!(await verifySignature(header.replace(/t=\d+/, `t=${t + 1}`), body, secret, { now })));
  assert.ok(!(await verifySignature("", body, secret, { now })));
  assert.ok(!(await verifySignature("v1=abc", body, secret, { now })));
  // A second (rotated) signature alongside is fine.
  assert.ok(await verifySignature(`${header},v1=${"0".repeat(64)}`, body, secret, { now }));
});

/* ------------------------------------------------------------------ webhook URLs */

test("webhook URLs: public https hosts only", () => {
  const ok = (u: string) => validateWebhookUrl(u).ok;
  assert.ok(ok("https://hooks.copperline-networks.net/drc"));
  assert.ok(ok("https://psa.kittredgefreight.com:8443/in?tenant=7"));
  assert.ok(!ok("http://hooks.copperline-networks.net/drc"));
  assert.ok(!ok("ftp://hooks.copperline-networks.net/"));
  assert.ok(!ok("https://user:pass@hooks.copperline-networks.net/"));
  assert.ok(!ok("https://hooks.copperline-networks.net:22/"));
  assert.ok(!ok("not a url"));
  assert.ok(!ok(""));
  assert.ok(!ok("https://localhost/"));
  assert.ok(!ok("https://api.localhost/"));
  assert.ok(!ok("https://intranet/"));
  assert.ok(!ok("https://printer.local/"));
  assert.ok(!ok("https://metadata.google.internal/computeMetadata/v1/"));
  assert.ok(!ok("https://dryruncyber.com/api/v1/me"));
  assert.ok(!ok("https://evil.workers.dev/"));
  assert.ok(!ok("https://hooks.copperline.example/"));
  assert.ok(validateWebhookUrl("https://hooks.copperline.example/", { allowExampleHosts: true }).ok);
});

test("webhook URLs: IP literals, including private and metadata ones in odd encodings, are refused", () => {
  const bad = [
    "https://127.0.0.1/",
    "https://10.1.2.3/",
    "https://172.20.0.1/",
    "https://192.168.1.10/",
    "https://169.254.169.254/latest/meta-data/",
    "https://100.100.100.200/",
    "https://0.0.0.0/",
    "https://2130706433/", // 127.0.0.1 as a number
    "https://0x7f000001/", // hex
    "https://0177.0.0.1/", // octal
    "https://[::1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://[::ffff:a9fe:a9fe]/", // 169.254.169.254 mapped
    "https://[fd00::1]/",
    "https://[fe80::1]/",
    "https://8.8.8.8/", // public, but literal IPs aren't allowed either
    "https://[2606:4700::1111]/",
  ];
  for (const u of bad) assert.equal(validateWebhookUrl(u).ok, false, u);
});

test("private address detection", () => {
  for (const ip of ["10.0.0.1", "127.0.0.1", "169.254.169.254", "172.31.255.255", "192.168.0.1", "100.64.0.1", "224.0.0.1", "0.0.0.0", "::1", "::", "fc00::1", "fe80::abcd", "::ffff:10.0.0.1", "64:ff9b::a9fe:a9fe"])
    assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) assert.ok(!isPrivateAddress(ip), ip);
});

/* ------------------------------------------------------------------ pagination, retries, rate windows */

test("cursors round-trip and reject junk", () => {
  assert.equal(decodeCursor(encodeCursor("o_abc123")), "o_abc123");
  assert.equal(decodeCursor(null), null);
  assert.equal(decodeCursor("%%%"), false);
  assert.equal(decodeCursor(encodeCursor("o_1'; DROP TABLE orgs")), false);
});

test("limits and pages", () => {
  assert.equal(parseLimit(null), 50);
  assert.equal(parseLimit("10"), 10);
  assert.equal(parseLimit("0"), null);
  assert.equal(parseLimit("101"), null);
  assert.equal(parseLimit("abc"), null);
  const rows = ["c", "a", "e", "b", "d"].map((id) => ({ id }));
  const p1 = page(rows, null, 2);
  assert.deepEqual(p1.data.map((r) => r.id), ["a", "b"]);
  assert.ok(p1.hasMore);
  const p2 = page(rows, decodeCursor(p1.nextCursor) as string, 2);
  assert.deepEqual(p2.data.map((r) => r.id), ["c", "d"]);
  const p3 = page(rows, decodeCursor(p2.nextCursor) as string, 2);
  assert.deepEqual(p3.data.map((r) => r.id), ["e"]);
  assert.equal(p3.hasMore, false);
  assert.equal(p3.nextCursor, null);
});

test("retry backoff grows and then stops", () => {
  assert.equal(nextRetryDelayMs(1), 60_000);
  assert.equal(nextRetryDelayMs(2), 5 * 60_000);
  assert.equal(nextRetryDelayMs(7), 1440 * 60_000);
  assert.equal(nextRetryDelayMs(8), null);
});

test("rate windows", () => {
  const w = rateWindow(120_500, 60);
  assert.equal(w.window, 2);
  assert.equal(w.resetAt, 180);
});
