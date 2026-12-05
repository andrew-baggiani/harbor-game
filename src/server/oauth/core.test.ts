import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import {
  authorizationServerMetadata,
  basicCredentials,
  bearerChallenge,
  canonicalResource,
  checkCimdDocument,
  checkRedirectUri,
  checkRegistration,
  cimdCacheMs,
  grantedScopes,
  isCimdUrl,
  isCredential,
  matchRedirectUri,
  narrowScopes,
  newCredential,
  protectedResourceMetadata,
  resourceMatches,
  TTL,
  verifyPkce,
  withParams,
} from "./core.ts";
import { hideRows, pseudonymizer } from "../api/pseudonym.ts";

const ORIGIN = "https://dryruncyber.com";

/* ------------------------------------------------------------------ PKCE */

test("PKCE: matches node's own computation, rejects a different or malformed verifier", async () => {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  assert.ok(await verifyPkce(verifier, challenge));
  assert.ok(!(await verifyPkce(randomBytes(32).toString("base64url"), challenge)));
  assert.ok(!(await verifyPkce("short", challenge)), "verifier under 43 chars");
  assert.ok(!(await verifyPkce(verifier + "!", challenge)), "illegal character");
  assert.ok(!(await verifyPkce(undefined, challenge)));
  // "plain" would be verifier === challenge; that never verifies here.
  assert.ok(!(await verifyPkce(challenge, challenge)));
});

/* ------------------------------------------------------------------ redirect URIs */

test("redirect URIs that may be registered", () => {
  assert.ok(checkRedirectUri("https://claude.ai/api/mcp/auth_callback").ok);
  assert.ok(checkRedirectUri("https://chatgpt.com/connector_platform_oauth_redirect").ok);
  assert.ok(checkRedirectUri("http://localhost/callback").ok);
  assert.ok(checkRedirectUri("http://127.0.0.1:33418/callback").ok);
  assert.ok(checkRedirectUri("http://[::1]:5000/cb").ok);
  for (const bad of ["http://claude.ai/cb", "javascript:alert(1)", "https://claude.ai/cb#frag", "https://user:pw@claude.ai/cb", "cursor://cb", "https://intranet/cb", "https://10.0.0.5/cb", "", "x".repeat(600)])
    assert.ok(!checkRedirectUri(bad).ok, bad);
});

test("redirect matching is exact, except the port of a loopback redirect", () => {
  const reg = ["https://claude.ai/api/mcp/auth_callback", "http://localhost/callback", "http://127.0.0.1/callback"];
  assert.ok(matchRedirectUri("https://claude.ai/api/mcp/auth_callback", reg));
  assert.ok(!matchRedirectUri("https://claude.ai/api/mcp/auth_callback/", reg), "trailing slash");
  assert.ok(!matchRedirectUri("https://claude.ai/api/mcp/auth_callback?x=1", reg), "added query");
  assert.ok(!matchRedirectUri("https://CLAUDE.ai/api/mcp/auth_callback", reg), "case differs: not exact");
  assert.ok(!matchRedirectUri("https://claude.ai:8443/api/mcp/auth_callback", reg), "https port is never ignored");
  assert.ok(!matchRedirectUri("https://evil.example/api/mcp/auth_callback", reg));
  assert.ok(matchRedirectUri("http://localhost:3118/callback", reg));
  assert.ok(matchRedirectUri("http://127.0.0.1:53682/callback", reg));
  assert.ok(!matchRedirectUri("http://127.0.0.1:53682/other", reg), "loopback path still exact");
  assert.ok(!matchRedirectUri("http://127.0.0.1:53682/callback?x=1", reg));
  assert.ok(!matchRedirectUri("http://[::1]:53682/callback", reg), "a different loopback host isn't the registered one");
  assert.ok(!matchRedirectUri("http://localhost.evil.example/callback", reg));
  assert.ok(!matchRedirectUri(undefined, reg));
});

test("authorization response parameters, including iss (RFC 9207)", () => {
  const u = new URL(withParams("https://claude.ai/api/mcp/auth_callback?keep=1", { code: "c", state: "s&x", iss: ORIGIN, error: null }));
  assert.equal(u.searchParams.get("keep"), "1");
  assert.equal(u.searchParams.get("state"), "s&x");
  assert.equal(u.searchParams.get("iss"), ORIGIN);
  assert.equal(u.searchParams.has("error"), false);
});

/* ------------------------------------------------------------------ audience and scope */

test("audience binding: only this origin's /mcp is a valid resource", () => {
  assert.ok(resourceMatches("https://dryruncyber.com/mcp", ORIGIN));
  assert.ok(resourceMatches("HTTPS://DryRunCyber.com/mcp/", ORIGIN), "scheme/host case and a trailing slash are tolerated");
  assert.ok(resourceMatches(undefined, ORIGIN), "absent: the only resource there is");
  assert.ok(!resourceMatches("https://dryruncyber.com", ORIGIN));
  assert.ok(!resourceMatches("https://dryruncyber.com/api/v1", ORIGIN));
  assert.ok(!resourceMatches("https://dryruncyber.com.evil.example/mcp", ORIGIN));
  assert.ok(!resourceMatches("https://dryruncyber.com/mcp#x", ORIGIN));
  assert.ok(!resourceMatches("https://dryruncyber.com/mcp?x=1", ORIGIN));
  assert.equal(canonicalResource("https://DryRunCyber.com/mcp/"), "https://dryruncyber.com/mcp");
});

test("scopes: read only, refresh can narrow but never widen", () => {
  assert.deepEqual(grantedScopes("read write admin"), ["read"]);
  assert.deepEqual(grantedScopes(undefined), ["read"]);
  assert.deepEqual(narrowScopes(undefined, ["read"]), ["read"]);
  assert.deepEqual(narrowScopes("read offline_access", ["read"]), ["read"]);
  assert.equal(narrowScopes("read write", ["read"]), null);
  assert.equal(narrowScopes("write", ["read"]), null);
});

/* ------------------------------------------------------------------ credentials */

test("credentials: prefixed, long, random and recognized by kind only", () => {
  const a = newCredential("access");
  const r = newCredential("refresh");
  assert.match(a, /^drc_at_[A-Za-z0-9]{43}$/);
  assert.match(r, /^drc_rt_[A-Za-z0-9]{43}$/);
  assert.notEqual(a, newCredential("access"));
  assert.ok(isCredential("access", a));
  assert.ok(!isCredential("refresh", a));
  assert.ok(!isCredential("access", a + "x"));
  assert.ok(!isCredential("access", "drc_live_" + String(a).slice(7)));
  assert.match(newCredential("client"), /^drc_client_[A-Za-z0-9]{24}$/);
  assert.ok(TTL.access <= 60 * 60_000, "short-lived access tokens");
  assert.ok(TTL.code <= 10 * 60_000, "codes live minutes");
});

test("HTTP Basic client credentials (form-urlencoded inside)", () => {
  const h = "Basic " + Buffer.from("drc_client_abc:s%2Fecret").toString("base64");
  assert.deepEqual(basicCredentials(h), { id: "drc_client_abc", secret: "s/ecret" });
  assert.equal(basicCredentials("Bearer x"), null);
  assert.equal(basicCredentials("Basic !!!"), null);
});

/* ------------------------------------------------------------------ client metadata */

test("DCR: valid public registration; RFC default auth is client_secret_basic", () => {
  const r = checkRegistration({ client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"] });
  assert.ok(r.ok && r.value.token_endpoint_auth_method === "none");
  const d = checkRegistration({ redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"] });
  assert.ok(d.ok && d.value.token_endpoint_auth_method === "client_secret_basic" && d.value.client_name === "Unnamed assistant");
});

test("DCR: refuses bad redirects, grants and auth methods; cleans the name", () => {
  assert.equal((checkRegistration({ redirect_uris: [] }) as { error: string }).error, "invalid_redirect_uri");
  assert.equal((checkRegistration({ redirect_uris: ["http://evil.example/cb"] }) as { error: string }).error, "invalid_redirect_uri");
  assert.ok(!checkRegistration({ redirect_uris: ["https://a.example/cb"], grant_types: ["client_credentials"] }).ok);
  assert.ok(!checkRegistration({ redirect_uris: ["https://a.example/cb"], grant_types: ["implicit"] }).ok);
  assert.ok(!checkRegistration({ redirect_uris: ["https://a.example/cb"], response_types: ["token"] }).ok);
  assert.ok(!checkRegistration({ redirect_uris: ["https://a.example/cb"], token_endpoint_auth_method: "private_key_jwt" }).ok);
  assert.ok(!checkRegistration({ redirect_uris: Array.from({ length: 11 }, (_, i) => `https://a.example/${i}`) }).ok);
  const r = checkRegistration({ client_name: "Bad\u202eName\u0000 " + "x".repeat(200), redirect_uris: ["https://a.example/cb"] });
  assert.ok(r.ok && !r.value.client_name.includes("\u202e") && !r.value.client_name.includes(String.fromCharCode(0)) && r.value.client_name.length <= 80);
});

test("CIMD URLs: public https with a path only", () => {
  assert.ok(isCimdUrl("https://claude.ai/oauth/claude-code-client-metadata"));
  assert.ok(isCimdUrl("https://chatgpt.com/oauth/client.json"));
  for (const bad of ["https://claude.ai", "https://claude.ai/", "http://claude.ai/x", "https://10.1.2.3/x", "https://localhost/x", "https://metadata.internal/x", "https://a.example:8443/x", "https://a.example/x?y=1", "https://a.example/x#y", "https://u:p@a.example/x"])
    assert.ok(!isCimdUrl(bad), bad);
  assert.ok(!isCimdUrl("http://127.0.0.1:5555/client.json"));
  assert.ok(isCimdUrl("http://127.0.0.1:5555/client.json", { allowLocalHttp: true }));
});

test("CIMD documents: client_id must equal the URL; public clients only", () => {
  const url = "https://claude.ai/oauth/claude-code-client-metadata";
  // The live document (fetched 2026-12-05).
  const doc = { client_id: url, client_name: "Claude Code", client_uri: "https://claude.ai", redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
  const ok = checkCimdDocument(url, doc);
  assert.ok(ok.ok && ok.value.client_name === "Claude Code" && ok.value.token_endpoint_auth_method === "none");
  assert.ok(!checkCimdDocument("https://evil.example/client.json", doc).ok, "a copied document on another URL");
  assert.ok(!checkCimdDocument(url, { ...doc, client_name: "" }).ok);
  assert.ok(!checkCimdDocument(url, { ...doc, token_endpoint_auth_method: "client_secret_post" }).ok);
  assert.ok(!checkCimdDocument(url, { ...doc, client_secret: "x" }).ok);
  assert.ok(!checkCimdDocument(url, { ...doc, redirect_uris: ["http://evil.example/cb"] }).ok);
  assert.ok(!checkCimdDocument(url, [doc]).ok);
});

test("CIMD cache lifetime is bounded", () => {
  assert.equal(cimdCacheMs("public, max-age=300"), 300_000);
  assert.equal(cimdCacheMs("max-age=1"), TTL.cimdMin);
  assert.equal(cimdCacheMs("max-age=99999999"), TTL.cimdMax);
  assert.equal(cimdCacheMs(null), TTL.cimdDefault);
  assert.equal(cimdCacheMs("no-store"), TTL.cimdMin);
});

/* ------------------------------------------------------------------ metadata documents */

test("discovery documents", () => {
  const prm = protectedResourceMetadata(ORIGIN);
  assert.equal(prm.resource, "https://dryruncyber.com/mcp");
  assert.deepEqual(prm.authorization_servers, [ORIGIN]);
  assert.deepEqual(prm.scopes_supported, ["read"]);
  const as = authorizationServerMetadata(ORIGIN);
  assert.equal(as.issuer, ORIGIN);
  assert.deepEqual(as.code_challenge_methods_supported, ["S256"]);
  assert.equal(as.client_id_metadata_document_supported, true);
  assert.ok(as.token_endpoint_auth_methods_supported.includes("none"), "Claude picks CIMD only if none is listed");
  assert.equal(as.authorization_response_iss_parameter_supported, true);
  assert.ok(!as.scopes_supported.includes("offline_access" as never));
  const c = bearerChallenge(ORIGIN, { error: "invalid_token" });
  assert.match(c, /^Bearer realm="Dry Run Cyber MCP", resource_metadata="https:\/\/dryruncyber\.com\/\.well-known\/oauth-protected-resource\/mcp", scope="read", error="invalid_token"$/);
});

/* ------------------------------------------------------------------ pseudonyms */

test("pseudonyms: stable per credential, different across credentials, case-insensitive email", async () => {
  const a = pseudonymizer("salt-a");
  const b = pseudonymizer("salt-b");
  const p1 = await a.person("Dana.Ruiz@kittredgefreight.example");
  const p2 = await a.person("dana.ruiz@kittredgefreight.example");
  assert.deepEqual(p1, p2);
  assert.match(p1.name, /^Learner [0-9A-F]{6}$/);
  assert.match(p1.email, /^learner-[0-9a-f]{6}@hidden\.invalid$/);
  assert.notEqual((await b.person("dana.ruiz@kittredgefreight.example")).name, p1.name);
  assert.notEqual((await a.person("lee.hart@kittredgefreight.example")).name, p1.name);
  // A fresh pseudonymizer with the same salt (the next request) gives the same labels.
  assert.deepEqual(await pseudonymizer("salt-a").person("dana.ruiz@kittredgefreight.example"), p1);
});

test("hideRows: replaces name and email only, keeps everything else; no-op without a pseudonymizer", async () => {
  const rows = [
    { id: "u_1", email: "dana.ruiz@kittredgefreight.example", name: "Dana Ruiz", status: "in_progress", score: 200, shifts: [{ id: "monday", status: "complete" }], last_activity_at: "2026-12-01T10:00:00.000Z" },
    { id: "u_2", email: "lee.hart@kittredgefreight.example", name: null, status: "not_started", score: 0, shifts: [], last_activity_at: null },
  ];
  assert.equal(await hideRows(null, rows), rows);
  const out = await hideRows(pseudonymizer("s"), rows);
  assert.equal(out.length, 2);
  for (const [i, r] of out.entries()) {
    assert.match(r.name ?? "", /^Learner /);
    assert.match(r.email, /@hidden\.invalid$/);
    const { name: _n, email: _e, ...rest } = r;
    const { name: _n0, email: _e0, ...orig } = rows[i];
    assert.deepEqual(rest, orig);
  }
  const csv = await hideRows(pseudonymizer("s"), [{ ts: 1, email: "dana.ruiz@kittredgefreight.example", kind: "decision" }]);
  assert.ok(!("name" in csv[0]), "rows without a name don't gain one");
  assert.equal(csv[0].email, out[0].email, "same person, same pseudonym across shapes");
});
