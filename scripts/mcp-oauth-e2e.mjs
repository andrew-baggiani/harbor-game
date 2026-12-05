// End-to-end check of OAuth for AI assistants on the MCP server, against a local Worker, with invented local data.
//
//   DEPLOY_TARGET=cloudflare npm run build
//   for f in migrations-d1/*.sql; do npx wrangler d1 execute dryrun-portal --local --persist-to /tmp/wst-oauth -c .output/server/wrangler.json --file $f; done
//   npx wrangler dev -c .output/server/wrangler.json --local --port 8899 --persist-to /tmp/wst-oauth \
//     --var OWNER_EMAILS:owner@dryrun-qa.example --var DRC_DEV_LOCAL_OAUTH:1
//   node scripts/mcp-oauth-e2e.mjs
//
// Discovery → registration (DCR, and a Client ID Metadata Document served from 127.0.0.1) → authorize → sign-in with
// the local devLink → consent → token → tools/call → refresh → revoke → 401. Plus: cross-tenant denial, a learner
// refused at consent, a bad redirect_uri, PKCE mismatch, a reused code, refresh reuse detection, audience binding,
// hide names on keys and grants, and the portal list and revoke. One line per check; exits non-zero on failure.
// TOKENS=path writes a working access token (local only) for an SDK cross-check.
import fs from "node:fs";
import http from "node:http";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

// A keep-alive connection the local Worker closed while a slow `wrangler d1 execute` ran: retry once on a fresh one.
const rawFetch = globalThis.fetch;
globalThis.fetch = async (...args) => {
  try {
    return await rawFetch(...args);
  } catch (err) {
    if (err?.cause?.code === "UND_ERR_SOCKET") return rawFetch(...args);
    throw err;
  }
};

const BASE = process.env.BASE ?? "http://127.0.0.1:8899";
const PERSIST = process.env.PERSIST ?? "/tmp/wst-oauth";
const MCP = `${BASE}/mcp`;
let failures = 0;
let total = 0;
function check(name, ok, detail = "") {
  total++;
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail && !ok ? `  -> ${String(detail).slice(0, 500)}` : ""}`);
}
function sql(command) {
  const out = execFileSync("npx", ["wrangler", "d1", "execute", "dryrun-portal", "--local", "--persist-to", PERSIST, "-c", ".output/server/wrangler.json", "--json", "--command", command], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return JSON.parse(out)[0].results;
}

/* ------------------------------------------------------------------ portal helpers */

async function signIn(email, next) {
  const r = await fetch(`${BASE}/api/auth/request`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ email, ...(next ? { next } : {}) }) });
  const { devLink } = await r.json();
  const v = await fetch(devLink.replace(/^http:\/\/localhost:\d+/, BASE), { redirect: "manual" });
  return { cookie: v.headers.get("set-cookie").split(";")[0], location: v.headers.get("location") };
}
async function portal(cookie, path, body) {
  const r = await fetch(`${BASE}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { ...(cookie ? { cookie } : {}), ...(body === undefined ? {} : { "content-type": "application/json", origin: BASE }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: r.status, json, text };
}

/* ------------------------------------------------------------------ OAuth helpers (what an MCP client does) */

const b64url = (buf) => Buffer.from(buf).toString("base64url");
function pkce() {
  const verifier = b64url(crypto.randomBytes(32));
  return { verifier, challenge: b64url(crypto.createHash("sha256").update(verifier).digest()) };
}
async function form(path, params, headers = {}) {
  const r = await fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(params).toString() });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* empty */
  }
  return { status: r.status, json, text, headers: r.headers };
}
async function authorize(params) {
  const u = new URL(`${BASE}/oauth/authorize`);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
  const r = await fetch(u, { redirect: "manual" });
  return { status: r.status, location: r.headers.get("location") ?? "" };
}
const requestIdOf = (location) => new URL(location, BASE).searchParams.get("request");

/** The browser part: authorize → (signed in) consent → back to the client with a code. */
async function connect({ clientId, redirectUri, cookie, workspace, hideNames = false, state = "st-" + crypto.randomBytes(4).toString("hex"), resource = MCP }) {
  const p = pkce();
  const a = await authorize({ response_type: "code", client_id: clientId, redirect_uri: redirectUri, code_challenge: p.challenge, code_challenge_method: "S256", state, scope: "read", resource });
  const request = requestIdOf(a.location);
  const info = await portal(cookie, `/api/oauth/consent?request=${encodeURIComponent(request)}`);
  const ws = workspace ?? info.json?.workspaces?.[0]?.id;
  const d = await portal(cookie, "/api/oauth/consent", { request, decision: "approve", workspace: ws, hideNames });
  const back = d.json?.redirect ? new URL(d.json.redirect) : null;
  return { authorizeStatus: a.status, authorizeLocation: a.location, request, info, decision: d, back, code: back?.searchParams.get("code"), state, returnedState: back?.searchParams.get("state"), iss: back?.searchParams.get("iss"), pkce: p };
}
const exchange = (clientId, code, redirectUri, verifier, extra = {}) => form("/oauth/token", { grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier, client_id: clientId, resource: MCP, ...extra });
const refresh = (clientId, rt, extra = {}) => form("/oauth/token", { grant_type: "refresh_token", refresh_token: rt, client_id: clientId, resource: MCP, ...extra });

/* ------------------------------------------------------------------ MCP helpers */

let nextId = 1;
async function mcp(token, method, params, rawAuth) {
  const r = await fetch(MCP, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25", ...(rawAuth ? { authorization: rawAuth } : token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, ...(params ? { params } : {}) }),
  });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* empty */
  }
  return { status: r.status, json, text, headers: r.headers };
}
const tool = async (token, name, args = {}) => {
  const r = await mcp(token, "tools/call", { name, arguments: args });
  return { ...r, data: r.json?.result?.structuredContent, summary: r.json?.result?.content?.[0]?.text ?? "", isError: r.json?.result?.isError };
};

/* ------------------------------------------------------------------ seed (invented local data) */

const owner = (await signIn("owner@dryrun-qa.example")).cookie;
const pA = (await portal(owner, "/api/partner", { action: "create", name: "Copperline Networks" })).json;
const pB = (await portal(owner, "/api/partner", { action: "create", name: "Larkspur Managed IT" })).json;
await portal(owner, "/api/owner", { action: "addAdmin", account: `p:${pA.id}`, email: "admin@copperline-qa.example" });
await portal(owner, "/api/owner", { action: "addAdmin", account: `p:${pB.id}`, email: "admin@larkspur-qa.example" });
const adminA = (await signIn("admin@copperline-qa.example")).cookie;
const adminB = (await signIn("admin@larkspur-qa.example")).cookie;
for (const p of [pA, pB]) sql(`INSERT INTO subscriptions (id, partner_id, plan, seats, status, created_at) VALUES ('s_oa_${p.id}', '${p.id}', 'msp', NULL, 'active', ${Date.now()})`);
const mk = async (cookie, partnerId, name, domain) => (await portal(cookie, "/api/partner", { action: "createOrg", partnerId, name, domain })).json;
const kittredge = await mk(adminA, pA.id, "Kittredge Freight", "kittredgefreight.example");
const pinecrest = await mk(adminA, pA.id, "Pinecrest Credit Union", "pinecrestcu.example");
const harrow = await mk(adminB, pB.id, "Harrow Dental", "harrowdental.example");
const directAdmin = (await signIn("it@bayfieldvet.example")).cookie;
const direct = (await portal(directAdmin, "/api/org", { action: "create", name: "Bayfield Veterinary", domain: "bayfieldvet.example" })).json;
check("seed: two MSPs, three client orgs, one direct customer", [pA, pB, kittredge, pinecrest, harrow, direct].every((o) => o?.id));
await portal(adminA, "/api/org", { action: "invite", orgId: kittredge.id, emails: "dana.ruiz@kittredgefreight.example,lee.hart@kittredgefreight.example" });
await portal(adminA, "/api/org", { action: "invite", orgId: pinecrest.id, emails: "teller1@pinecrestcu.example" });
await portal(adminB, "/api/org", { action: "invite", orgId: harrow.id, emails: "front.desk@harrowdental.example" });
let run = 0;
async function learner(email, orgId, name, choices) {
  const s = (await signIn(email)).cookie;
  await portal(s, "/api/org", { action: "displayName", orgId, displayName: name });
  for (const c of choices) await portal(s, "/api/events", { runId: `oa-run-${String(++run).padStart(4, "0")}`, choiceId: c });
  return s;
}
const danaCookie = await learner("dana.ruiz@kittredgefreight.example", kittredge.id, "Dana Ruiz", ["signin-yes", "wire-send"]);
await learner("lee.hart@kittredgefreight.example", kittredge.id, "Lee Hart", ["signin-yes", "usb-plug"]);
await learner("teller1@pinecrestcu.example", pinecrest.id, "Ana Teller", ["usb-plug"]);
await learner("front.desk@harrowdental.example", harrow.id, "Harrow Front Desk", ["signin-yes"]);

/* ------------------------------------------------------------------ discovery */

const unauth = await mcp(null, "tools/list");
const challenge = unauth.headers.get("www-authenticate") ?? "";
check("POST /mcp without a token -> 401 with WWW-Authenticate resource_metadata and scope", unauth.status === 401 && /resource_metadata="http:\/\/127\.0\.0\.1:8899\/\.well-known\/oauth-protected-resource\/mcp"/.test(challenge) && /scope="read"/.test(challenge), challenge);
const rmUrl = /resource_metadata="([^"]+)"/.exec(challenge)?.[1];
const prm = await (await fetch(rmUrl)).json();
const prmRoot = await (await fetch(`${BASE}/.well-known/oauth-protected-resource`)).json();
check("Protected Resource Metadata (path-inserted and root): resource is /mcp, one authorization server", prm.resource === MCP && prm.authorization_servers?.[0] === BASE && JSON.stringify(prm) === JSON.stringify(prmRoot), JSON.stringify(prm));
const asm = await (await fetch(`${prm.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json();
check(
  "AS metadata: issuer = origin, S256 only, CIMD + DCR, iss parameter, public and secret client auth",
  asm.issuer === BASE &&
    JSON.stringify(asm.code_challenge_methods_supported) === '["S256"]' &&
    asm.client_id_metadata_document_supported === true &&
    asm.registration_endpoint === `${BASE}/oauth/register` &&
    asm.authorization_response_iss_parameter_supported === true &&
    asm.token_endpoint_auth_methods_supported.includes("none") &&
    asm.revocation_endpoint === `${BASE}/oauth/revoke`,
  JSON.stringify(asm),
);

/* ------------------------------------------------------------------ registration */

const CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback";
const reg = async (body) => {
  const r = await fetch(asm.registration_endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const pub = await reg({ client_name: "Claude", redirect_uris: [CLAUDE_CB], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" });
check("DCR: public client registered (201, client_id, no secret)", pub.status === 201 && /^drc_client_/.test(pub.json?.client_id) && !pub.json.client_secret, JSON.stringify(pub.json));
const conf = await reg({ client_name: "ChatGPT", redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"], token_endpoint_auth_method: "client_secret_post" });
check("DCR: confidential client gets a secret once", conf.status === 201 && /^drc_cs_/.test(conf.json?.client_secret ?? ""), JSON.stringify(conf.json));
const evilReg = await reg({ client_name: "x", redirect_uris: ["javascript:alert(1)"] });
const httpReg = await reg({ client_name: "x", redirect_uris: ["http://attacker.example/cb"] });
check("DCR refuses non-https / non-loopback redirect URIs", evilReg.status === 400 && evilReg.json?.error === "invalid_redirect_uri" && httpReg.status === 400);
const clientId = pub.json.client_id;

/* ------------------------------------------------------------------ authorize, sign-in, consent, token */

const p0 = pkce();
const a0 = await authorize({ response_type: "code", client_id: clientId, redirect_uri: CLAUDE_CB, code_challenge: p0.challenge, code_challenge_method: "S256", state: "s0", scope: "read", resource: MCP });
check("authorize -> 302 to the consent screen /connect?request=", a0.status === 302 && /^\/connect\?request=drc_ar_/.test(a0.location), a0.location);
const req0 = requestIdOf(a0.location);
const anon = await portal(null, `/api/oauth/consent?request=${req0}`);
check("consent (signed out): shows client name and redirect host, asks to sign in", anon.status === 200 && anon.json.client.name === "Claude" && anon.json.redirect.host === "claude.ai" && anon.json.user === null);
// Sign in through the normal magic link with next=/connect?request=..., as the consent page does.
const signed = await signIn("admin@copperline-qa.example", `/connect?request=${req0}`);
check("magic-link sign-in returns to the consent screen", signed.location === `/connect?request=${req0}`, signed.location);
const info0 = await portal(signed.cookie, `/api/oauth/consent?request=${req0}`);
check("consent (MSP admin): one workspace, the MSP", info0.json?.workspaces?.length === 1 && info0.json.workspaces[0].id === `p:${pA.id}`, info0.text);
const noOrigin = await fetch(`${BASE}/api/oauth/consent`, { method: "POST", headers: { cookie: signed.cookie, "content-type": "application/json", origin: "https://attacker.example" }, body: JSON.stringify({ request: req0, decision: "approve", workspace: `p:${pA.id}` }) });
check("consent POST from another site is refused (CSRF)", noOrigin.status === 403);
const ws0 = await portal(signed.cookie, "/api/oauth/consent", { request: req0, decision: "approve", workspace: `p:${pB.id}` });
check("consent: can't pick a workspace you don't admin", ws0.status === 403);
const ok0 = await portal(signed.cookie, "/api/oauth/consent", { request: req0, decision: "approve", workspace: `p:${pA.id}`, hideNames: false });
const back0 = new URL(ok0.json.redirect);
check("approve -> back to the registered redirect with code, state and iss", back0.origin + back0.pathname === CLAUDE_CB && /^drc_ac_/.test(back0.searchParams.get("code")) && back0.searchParams.get("state") === "s0" && back0.searchParams.get("iss") === BASE, ok0.text);
const again = await portal(signed.cookie, "/api/oauth/consent", { request: req0, decision: "approve", workspace: `p:${pA.id}` });
check("a consent request can be answered once", again.status === 404 || again.status === 409);
const code0 = back0.searchParams.get("code");
const t0 = await exchange(clientId, code0, CLAUDE_CB, p0.verifier);
check(
  "token: access + refresh, Bearer, 1 hour, scope read, no-store",
  t0.status === 200 && /^drc_at_/.test(t0.json.access_token) && /^drc_rt_/.test(t0.json.refresh_token) && t0.json.token_type === "Bearer" && t0.json.expires_in === 3600 && t0.json.scope === "read" && t0.headers.get("cache-control") === "no-store",
  t0.text,
);
const at0 = t0.json.access_token;
const reused = await exchange(clientId, code0, CLAUDE_CB, p0.verifier);
check("reused code -> invalid_grant", reused.status === 400 && reused.json.error === "invalid_grant", reused.text);
check("reused code revokes what the first exchange issued", (await mcp(at0, "tools/list")).status === 401);
const dbRows = sql("SELECT COUNT(*) AS n FROM oauth_tokens WHERE token_hash = '" + at0 + "' OR token_hash LIKE 'drc_%'");
check("tokens are stored only as hashes", dbRows[0].n === 0);

// A fresh, clean connection for the rest.
const c1 = await connect({ clientId, redirectUri: CLAUDE_CB, cookie: signed.cookie });
const t1 = await exchange(clientId, c1.code, CLAUDE_CB, c1.pkce.verifier);
const at1 = t1.json?.access_token;
let rt1 = t1.json?.refresh_token;
check("second connection: token issued", t1.status === 200 && !!at1, t1.text);

/* ------------------------------------------------------------------ using the token */

const list = await mcp(at1, "tools/list");
check("tools/list with the OAuth token", list.status === 200 && list.json?.result?.tools?.length === 8, list.text);
const lc = await tool(at1, "list_clients");
const names = (lc.data?.clients ?? []).map((c) => c.name).sort().join();
check("tools/call list_clients: the MSP's own clients only", names === "Kittredge Freight,Pinecrest Credit Union", names || lc.text);
const foreign = await tool(at1, "get_client", { client: harrow.id });
check("cross-tenant: another MSP's client by id -> not found", foreign.isError === true && /No client/.test(foreign.summary), foreign.summary);
const foreignName = await tool(at1, "list_people", { client: "Harrow Dental" });
check("cross-tenant: another MSP's client by name -> not found", foreignName.isError === true, foreignName.summary);
const people = await tool(at1, "list_people", { client: "Kittredge Freight" });
const realNames = (people.data?.people ?? []).map((p) => p.name).sort().join();
check("names shown when hide names is off", realNames === "Dana Ruiz,Lee Hart", realNames || people.text);
const v1 = await fetch(`${BASE}/api/v1/me`, { headers: { authorization: `Bearer ${at1}` } });
check("audience: the MCP token is refused by /api/v1", v1.status === 401);
const audit = sql("SELECT user_id, email, action, target FROM audit_log WHERE area = 'mcp' ORDER BY at DESC LIMIT 1")[0];
check("audit: tools/call recorded with the person and the assistant, not the token", audit && audit.email === "admin@copperline-qa.example" && /grant=og_/.test(audit.target) && /app=Claude/.test(audit.target) && !JSON.stringify(audit).includes(at1), JSON.stringify(audit));
const rl = await mcp(at1, "tools/list");
check("rate limit headers per connection", rl.headers.get("x-ratelimit-limit") === "120");

/* ------------------------------------------------------------------ refresh rotation and reuse detection */

const r1 = await refresh(clientId, rt1);
check("refresh -> new access and a rotated refresh token", r1.status === 200 && r1.json.refresh_token !== rt1 && r1.json.access_token !== at1, r1.text);
const at2 = r1.json.access_token;
check("the new access token works", (await mcp(at2, "tools/list")).status === 200);
const wrongClient = await refresh(conf.json.client_id, r1.json.refresh_token, { client_secret: conf.json.client_secret });
check("refresh by another client -> invalid_grant (and the connection is revoked)", wrongClient.status === 400 && wrongClient.json.error === "invalid_grant");
const c2 = await connect({ clientId, redirectUri: CLAUDE_CB, cookie: signed.cookie });
const t2 = await exchange(clientId, c2.code, CLAUDE_CB, c2.pkce.verifier);
const r2 = await refresh(clientId, t2.json.refresh_token);
const reuse = await refresh(clientId, t2.json.refresh_token);
check("refresh token reuse -> invalid_grant", reuse.status === 400 && reuse.json.error === "invalid_grant", reuse.text);
check("reuse revokes the whole family (the newest access token stops working)", (await mcp(r2.json.access_token, "tools/list")).status === 401);
check("...and the newest refresh token too", (await refresh(clientId, r2.json.refresh_token)).json?.error === "invalid_grant");
const sc = await refresh(clientId, t2.json.refresh_token, { scope: "read write" });
check("refresh can't add scopes (or use a dead token)", sc.status === 400);

/* ------------------------------------------------------------------ revoke -> 401 */

const c3 = await connect({ clientId, redirectUri: CLAUDE_CB, cookie: signed.cookie });
const t3 = await exchange(clientId, c3.code, CLAUDE_CB, c3.pkce.verifier);
check("before revoke: 200", (await mcp(t3.json.access_token, "tools/list")).status === 200);
const rv = await form("/oauth/revoke", { token: t3.json.refresh_token, token_type_hint: "refresh_token", client_id: clientId });
check("revocation endpoint -> 200", rv.status === 200);
const after = await mcp(t3.json.access_token, "tools/list");
check("after revoke: 401 with invalid_token challenge", after.status === 401 && /error="invalid_token"/.test(after.headers.get("www-authenticate") ?? ""), after.headers.get("www-authenticate"));

/* ------------------------------------------------------------------ negative paths */

const pBad = pkce();
const badRedirect = await authorize({ response_type: "code", client_id: clientId, redirect_uri: "https://attacker.example/cb", code_challenge: pBad.challenge, code_challenge_method: "S256", state: "x" });
check("bad redirect_uri: never redirected there, our own error page instead", badRedirect.status === 302 && badRedirect.location === "/connect?error=redirect", badRedirect.location);
const badClient = await authorize({ response_type: "code", client_id: "drc_client_" + "A".repeat(24), redirect_uri: CLAUDE_CB, code_challenge: pBad.challenge, code_challenge_method: "S256" });
check("unknown client: our own error page", badClient.location === "/connect?error=client", badClient.location);
const plain = await authorize({ response_type: "code", client_id: clientId, redirect_uri: CLAUDE_CB, code_challenge: pBad.challenge, code_challenge_method: "plain", state: "p" });
const plainUrl = new URL(plain.location);
check("PKCE plain refused: error back to the client with state and iss", plainUrl.origin + plainUrl.pathname === CLAUDE_CB && plainUrl.searchParams.get("error") === "invalid_request" && plainUrl.searchParams.get("state") === "p" && plainUrl.searchParams.get("iss") === BASE, plain.location);
const noPkce = await authorize({ response_type: "code", client_id: clientId, redirect_uri: CLAUDE_CB, state: "n" });
check("PKCE missing refused", new URL(noPkce.location).searchParams.get("error") === "invalid_request");
const otherRes = await authorize({ response_type: "code", client_id: clientId, redirect_uri: CLAUDE_CB, code_challenge: pBad.challenge, code_challenge_method: "S256", resource: "https://api.other.example/mcp" });
check("authorize for another resource -> invalid_target", new URL(otherRes.location).searchParams.get("error") === "invalid_target");
const c4 = await connect({ clientId, redirectUri: CLAUDE_CB, cookie: signed.cookie });
const mismatch = await exchange(clientId, c4.code, CLAUDE_CB, pkce().verifier);
check("PKCE mismatch -> invalid_grant", mismatch.status === 400 && mismatch.json.error === "invalid_grant" && /PKCE/.test(mismatch.json.error_description), mismatch.text);
check("...and the code is spent", (await exchange(clientId, c4.code, CLAUDE_CB, c4.pkce.verifier)).json?.error === "invalid_grant");
const c5 = await connect({ clientId, redirectUri: CLAUDE_CB, cookie: signed.cookie });
const wrongRes = await exchange(clientId, c5.code, CLAUDE_CB, c5.pkce.verifier, { resource: "https://api.other.example/mcp" });
check("token request for another resource -> invalid_target", wrongRes.status === 400 && wrongRes.json.error === "invalid_target", wrongRes.text);
const c6 = await connect({ clientId, redirectUri: CLAUDE_CB, cookie: signed.cookie });
sql(`UPDATE oauth_codes SET expires_at = ${Date.now() - 1000} WHERE used_at IS NULL`);
check("expired code -> invalid_grant", (await exchange(clientId, c6.code, CLAUDE_CB, c6.pkce.verifier)).json?.error === "invalid_grant");
const c7 = await connect({ clientId, redirectUri: CLAUDE_CB, cookie: signed.cookie });
const wrongRedirect = await exchange(clientId, c7.code, "https://claude.ai/api/mcp/other", c7.pkce.verifier);
check("token redirect_uri must match the authorization request", wrongRedirect.json?.error === "invalid_grant");

// Confidential client: secret required.
const cc = await connect({ clientId: conf.json.client_id, redirectUri: "https://chatgpt.com/connector_platform_oauth_redirect", cookie: signed.cookie });
const noSecret = await exchange(conf.json.client_id, cc.code, "https://chatgpt.com/connector_platform_oauth_redirect", cc.pkce.verifier);
check("confidential client without its secret -> invalid_client 401", noSecret.status === 401 && noSecret.json.error === "invalid_client", noSecret.text);
const cc2 = await connect({ clientId: conf.json.client_id, redirectUri: "https://chatgpt.com/connector_platform_oauth_redirect", cookie: signed.cookie });
const basic = Buffer.from(`${conf.json.client_id}:${conf.json.client_secret}`).toString("base64");
const withBasic = await form("/oauth/token", { grant_type: "authorization_code", code: cc2.code, redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect", code_verifier: cc2.pkce.verifier, resource: MCP }, { authorization: `Basic ${basic}` });
check("confidential client with client_secret_basic -> tokens", withBasic.status === 200 && !!withBasic.json.access_token, withBasic.text);

// A learner can't connect.
const learnerSigned = await signIn("dana.ruiz@kittredgefreight.example");
const pl = pkce();
const al = await authorize({ response_type: "code", client_id: clientId, redirect_uri: CLAUDE_CB, code_challenge: pl.challenge, code_challenge_method: "S256", state: "l" });
const lreq = requestIdOf(al.location);
const linfo = await portal(learnerSigned.cookie, `/api/oauth/consent?request=${lreq}`);
check("learner at consent: no workspaces offered", linfo.status === 200 && linfo.json.user?.email === "dana.ruiz@kittredgefreight.example" && linfo.json.workspaces.length === 0, linfo.text);
const lapprove = await portal(learnerSigned.cookie, "/api/oauth/consent", { request: lreq, decision: "approve", workspace: `o:${kittredge.id}` });
check("learner approve -> 403", lapprove.status === 403, lapprove.text);
const ldeny = await portal(learnerSigned.cookie, "/api/oauth/consent", { request: lreq, decision: "deny" });
check("deny -> access_denied back to the client with state", new URL(ldeny.json.redirect).searchParams.get("error") === "access_denied" && new URL(ldeny.json.redirect).searchParams.get("state") === "l", ldeny.text);
void danaCookie;

/* ------------------------------------------------------------------ Client ID Metadata Document (served locally) */

let cimdDoc = null;
const srv = http.createServer((req, res) => {
  if (req.url === "/client.json" && cimdDoc) {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "max-age=300" });
    res.end(JSON.stringify(cimdDoc));
  } else {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const cimdUrl = `http://127.0.0.1:${srv.address().port}/client.json`;
cimdDoc = { client_id: cimdUrl, client_name: "Code Assistant (local)", redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"], grant_types: ["authorization_code", "refresh_token"], token_endpoint_auth_method: "none" };
const loopRedirect = "http://127.0.0.1:53682/callback";
const cm = await connect({ clientId: cimdUrl, redirectUri: loopRedirect, cookie: signed.cookie });
check("CIMD: authorize fetched the document; consent shows the name, metadata host and a loopback warning", cm.info.json?.client?.name === "Code Assistant (local)" && cm.info.json.client.metadataHost === new URL(cimdUrl).host && cm.info.json.redirect.onlyLoopback === true, cm.info.text);
check("CIMD: loopback redirect matched on any port (RFC 8252)", cm.back?.origin === "http://127.0.0.1:53682", cm.decision.text);
const ct = await exchange(cimdUrl, cm.code, loopRedirect, cm.pkce.verifier);
check("CIMD: public client token exchange", ct.status === 200 && (await mcp(ct.json.access_token, "tools/list")).status === 200, ct.text);
const loopPath = await authorize({ response_type: "code", client_id: cimdUrl, redirect_uri: "http://127.0.0.1:53682/other", code_challenge: pBad.challenge, code_challenge_method: "S256" });
check("CIMD: loopback path must still match exactly", loopPath.location === "/connect?error=redirect", loopPath.location);
// A document whose client_id isn't its URL is refused (cache cleared to force a fetch).
sql(`DELETE FROM oauth_clients WHERE id = '${cimdUrl}'`);
cimdDoc = { ...cimdDoc, client_id: "https://claude.ai/oauth/claude-code-client-metadata" };
const spoof = await authorize({ response_type: "code", client_id: cimdUrl, redirect_uri: loopRedirect, code_challenge: pBad.challenge, code_challenge_method: "S256" });
check("CIMD: document with a mismatched client_id refused", spoof.location === "/connect?error=client", spoof.location);
srv.close();

/* ------------------------------------------------------------------ hide names */

const h = await connect({ clientId, redirectUri: CLAUDE_CB, cookie: signed.cookie, hideNames: true });
const ht = await exchange(clientId, h.code, CLAUDE_CB, h.pkce.verifier);
const hat = ht.json.access_token;
const hp1 = await tool(hat, "list_people", { client: "Kittredge Freight" });
const hp2 = await tool(hat, "list_people", { client: "Kittredge Freight" });
const pseud = (hp1.data?.people ?? []).map((p) => `${p.name}|${p.email}`);
check("hide names (grant): names and emails are pseudonyms", pseud.length === 2 && pseud.every((s) => /^Learner [0-9A-F]{6}\|learner-[0-9a-f]{6}@hidden\.invalid$/.test(s)), pseud.join());
check("hide names: stable within the credential", JSON.stringify(hp1.data.people.map((p) => p.name)) === JSON.stringify(hp2.data.people.map((p) => p.name)));
check("hide names: no real name or email anywhere in the answer", !/Dana|Ruiz|Lee Hart|kittredgefreight\.example/.test(hp1.text), hp1.text);
check("hide names: statuses and shift counts intact", JSON.stringify(hp1.data.people.map((p) => [p.status, p.required_shifts_finished]).sort()) === JSON.stringify(people.data.people.map((p) => [p.status, p.required_shifts_finished]).sort()));
const risk = await tool(hat, "training_risk", { client: "Kittredge Freight" });
check("hide names: training_risk shows pseudonyms, topics and counts", !/Dana|Lee Hart|kittredgefreight/.test(risk.text) && /Learner [0-9A-F]{6}/.test(risk.text) && risk.data?.topics?.length > 0, risk.summary);
check("hide names: client names stay visible", (await tool(hat, "list_clients")).data?.clients?.some((c) => c.name === "Kittredge Freight"));
const h2 = await connect({ clientId, redirectUri: CLAUDE_CB, cookie: signed.cookie, hideNames: true });
const hat2 = (await exchange(clientId, h2.code, CLAUDE_CB, h2.pkce.verifier)).json.access_token;
const other = (await tool(hat2, "list_people", { client: "Kittredge Freight" })).data.people.map((p) => p.name).sort();
check("hide names: a different credential gets different pseudonyms", JSON.stringify(other) !== JSON.stringify(hp1.data.people.map((p) => p.name).sort()));

// Keys: hide names on /api/v1 and MCP.
const hk = (await portal(adminA, "/api/integrations", { action: "createKey", name: "Assistant (names hidden)", partnerId: pA.id, hideNames: true })).json;
const plainKey = (await portal(adminA, "/api/integrations", { action: "createKey", name: "PSA sync", partnerId: pA.id })).json;
const v1me = await (await fetch(`${BASE}/api/v1/me`, { headers: { authorization: `Bearer ${hk.key}` } })).json();
check("API key with hide names: /api/v1/me says hide_names true", v1me.hide_names === true && hk.created.hideNames === true, JSON.stringify(v1me));
const v1p = await (await fetch(`${BASE}/api/v1/clients/${kittredge.id}/people`, { headers: { authorization: `Bearer ${hk.key}` } })).json();
const v1plain = await (await fetch(`${BASE}/api/v1/clients/${kittredge.id}/people`, { headers: { authorization: `Bearer ${plainKey.key}` } })).json();
check("/api/v1 people: pseudonyms for the hiding key, real names for the other", v1p.data.every((p) => /^Learner /.test(p.name) && /@hidden\.invalid$/.test(p.email)) && v1plain.data.some((p) => p.name === "Dana Ruiz"));
check("/api/v1 people: same ids, statuses and shifts either way", JSON.stringify(v1p.data.map((p) => [p.id, p.status, p.shifts])) === JSON.stringify(v1plain.data.map((p) => [p.id, p.status, p.shifts])));
const csv = await (await fetch(`${BASE}/api/v1/clients/${kittredge.id}/evidence/decisions.csv`, { headers: { authorization: `Bearer ${hk.key}` } })).text();
check("/api/v1 decision log CSV: emails pseudonymized", !/kittredgefreight\.example/.test(csv) && /learner-[0-9a-f]{6}@hidden\.invalid/.test(csv), csv.slice(0, 300));
const pack = await (await fetch(`${BASE}/api/v1/clients/${kittredge.id}/evidence/pack`, { headers: { authorization: `Bearer ${hk.key}` } })).json();
check("/api/v1 evidence pack: people pseudonymized, client name kept", pack.people.every((p) => /^Learner /.test(p.name ?? "") && /@hidden\.invalid$/.test(p.email)) && pack.client.name === "Kittredge Freight");
const pcsv = /learner-([0-9a-f]{6})@/.exec(csv)?.[1];
const mcpHidden = await tool(hk.key, "list_people", { client: "Kittredge Freight" });
check("MCP with the hiding key: pseudonyms, consistent with the same key's REST answers", mcpHidden.data.people.every((p) => /^Learner /.test(p.name)) && JSON.stringify(mcpHidden.data.people.map((p) => p.email).sort()) === JSON.stringify(v1p.data.map((p) => p.email).sort()) && !!pcsv);
await portal(adminA, "/api/integrations", { action: "setKeyHideNames", id: plainKey.created.id, hideNames: true, partnerId: pA.id });
const toggled = await (await fetch(`${BASE}/api/v1/clients/${kittredge.id}/people`, { headers: { authorization: `Bearer ${plainKey.key}` } })).json();
check("toggling hide names on an existing key takes effect on the next request", toggled.data.every((p) => /^Learner /.test(p.name)));
const crossKey = await portal(adminB, "/api/integrations", { action: "setKeyHideNames", id: hk.created.id, hideNames: false, partnerId: pB.id });
check("another MSP can't change this key's setting", crossKey.status === 404);

/* ------------------------------------------------------------------ API keys unchanged, and the xAI-style bare header */

check("API key Bearer auth still works on /mcp", (await mcp(plainKey.key, "tools/list")).status === 200);
const bare = await mcp(null, "tools/list", undefined, plainKey.key);
check("a bare key in the Authorization header also works (xAI remote MCP `authorization`)", bare.status === 200, `${bare.status} ${bare.text}`);
check("a bare unknown value does not", (await mcp(null, "tools/list", undefined, "drc_live_" + "x".repeat(40))).json?.error?.message?.includes("isn't valid"));

/* ------------------------------------------------------------------ portal: list and revoke */

const integ = await portal(adminA, `/api/integrations?partner=${pA.id}`);
const conns = integ.json?.connections ?? [];
check(
  "portal lists connected assistants (name, who, when, last used, hide names)",
  conns.length >= 3 && conns.every((c) => c.connectedBy === "admin@copperline-qa.example" && c.createdAt) && conns.some((c) => c.hideNames) && conns.some((c) => c.lastUsedAt) && conns.some((c) => c.clientName === "Code Assistant (local)"),
  JSON.stringify(conns).slice(0, 400),
);
check("revoked and failed connections aren't listed", !conns.some((c) => c.id === sql("SELECT id FROM oauth_grants WHERE revoked_at IS NOT NULL LIMIT 1")[0]?.id));
check("the other MSP sees none of them", ((await portal(adminB, `/api/integrations?partner=${pB.id}`)).json?.connections ?? []).length === 0);
// The first hide-names connection (the one `hat` belongs to).
const hiddenId = sql("SELECT id FROM oauth_grants WHERE hide_names = 1 AND revoked_at IS NULL ORDER BY created_at LIMIT 1")[0].id;
const hidden = conns.find((c) => c.id === hiddenId);
const crossRevoke = await portal(adminB, "/api/integrations", { action: "revokeConnection", id: hidden.id, partnerId: pB.id });
check("another MSP can't revoke it", crossRevoke.status === 404 && (await mcp(hat, "tools/list")).status === 200);
const pr = await portal(adminA, "/api/integrations", { action: "revokeConnection", id: hidden.id, partnerId: pA.id });
const afterRevoke = await mcp(hat, "tools/list");
const refreshAfter = await refresh(clientId, ht.json.refresh_token);
check("portal Revoke -> the assistant gets 401 on its next request, and can't refresh", pr.status === 200 && afterRevoke.status === 401 && refreshAfter.json?.error === "invalid_grant", `${pr.status} ${pr.text} ${afterRevoke.status} ${refreshAfter.text}`);

/* ------------------------------------------------------------------ losing admin rights */

const c8 = await connect({ clientId, redirectUri: CLAUDE_CB, cookie: signed.cookie });
const t8 = await exchange(clientId, c8.code, CLAUDE_CB, c8.pkce.verifier);
if (process.env.TOKENS) fs.writeFileSync(process.env.TOKENS, JSON.stringify({ access: t8.json.access_token, base: BASE }));
const adminUser = sql("SELECT id FROM users WHERE email = 'admin@copperline-qa.example'")[0].id;
const saved = sql(`SELECT * FROM memberships WHERE user_id = '${adminUser}' AND role = 'partner_admin'`)[0];
sql(`DELETE FROM memberships WHERE id = '${saved.id}'`);
check("an admin who loses the role: their assistant's token stops working", (await mcp(t8.json.access_token, "tools/list")).status === 401);
check("...and refresh fails and revokes", (await refresh(clientId, t8.json.refresh_token)).json?.error === "invalid_grant");
const cols = Object.keys(saved);
sql(`INSERT INTO memberships (${cols.join(", ")}) VALUES (${cols.map((c) => (saved[c] === null ? "NULL" : typeof saved[c] === "number" ? saved[c] : `'${String(saved[c]).replace(/'/g, "''")}'`)).join(", ")})`);

/* ------------------------------------------------------------------ nothing secret in logs */

const logged = sql("SELECT action, target FROM audit_log WHERE area IN ('oauth', 'mcp', 'integrations')");
check("audit log holds no codes or tokens", !JSON.stringify(logged).match(/drc_(at|rt|ac|cs|ar)_[A-Za-z0-9]{20}/), JSON.stringify(logged).slice(0, 300));

console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
