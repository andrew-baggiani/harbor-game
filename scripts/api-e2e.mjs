// End-to-end check of the public API (/api/v1), API keys, webhooks and apiGuard against a local Worker.
// Uses only invented local data. Run against a fresh local database:
//
//   DEPLOY_TARGET=cloudflare npm run build
//   for f in migrations-d1/*.sql; do npx wrangler d1 execute dryrun-portal --local --persist-to /tmp/wst-api -c .output/server/wrangler.json --file $f; done
//   npx wrangler dev -c .output/server/wrangler.json --local --port 8844 --persist-to /tmp/wst-api \
//     --var OWNER_EMAILS:owner@dryrun-qa.example --var DRC_DEV_LOCAL_WEBHOOKS:1
//   node --experimental-strip-types scripts/api-e2e.mjs
//
// It prints one line per check and exits non-zero if any fail.
import http from "node:http";
import { execFileSync } from "node:child_process";
import { verifySignature } from "../src/server/api/core.ts";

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

const BASE = process.env.BASE ?? "http://127.0.0.1:8844";
const PERSIST = process.env.PERSIST ?? "/tmp/wst-api";
const HOOK_PORT = 9911;
let failures = 0;
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok });
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail && !ok ? `  -> ${detail}` : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function sql(command) {
  const out = execFileSync(process.env.WRANGLER_BIN ?? "npx", [...(process.env.WRANGLER_BIN ? [] : ["wrangler"]), "d1", "execute", "dryrun-portal", "--local", "--persist-to", PERSIST, "-c", process.env.WRANGLER_CONFIG ?? ".output/server/wrangler.json", "--json", "--command", command], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return JSON.parse(out)[0].results;
}

/* ------------------------------------------------------------------ webhook receiver */

const received = [];
let hookStatus = 200;
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    received.push({ path: req.url, headers: req.headers, body });
    res.statusCode = req.url.includes("fail") ? 500 : hookStatus;
    res.end("ok");
  });
});
await new Promise((r) => server.listen(HOOK_PORT, "127.0.0.1", r));

/* ------------------------------------------------------------------ sessions */

async function signIn(email) {
  const r = await fetch(`${BASE}/api/auth/request`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
  const { devLink } = await r.json();
  // The link's GET only shows "Sign in as …?"; the page's button POSTs the token.
  const token = new URL(devLink).searchParams.get("token");
  const v = await fetch(`${BASE}/api/auth/verify`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", origin: BASE }, body: new URLSearchParams({ token }) });
  const cookie = v.headers.getSetCookie().find((c) => c.includes("drc_session=") && !/Max-Age=0/.test(c)).split(";")[0];
  return cookie;
}

// A completion only counts when the same run holds a decision for every beat of the shift, so play them first.
// The shift content is TypeScript with path aliases; jiti (already in node_modules) loads it the way Vite would.
const { createJiti } = await import("jiti");
const jiti = createJiti(import.meta.url, { alias: { "@": new URL("../src", import.meta.url).pathname } });
const { mondayScenarios } = await jiti.import("../src/game/scenarios.ts");
const { shiftById } = await jiti.import("../src/content/week/index.ts");
function choicesFor(shift) {
  const scenarios = shift === "monday" ? mondayScenarios : shiftById(shift).beats.map((b) => b.scenario);
  return scenarios.map((sc) => (sc.choices.find((c) => c.ok) ?? sc.choices[0]).id);
}
async function playShift(cookie, shift, runId) {
  for (const choiceId of choicesFor(shift)) {
    const d = await portal(cookie, "/api/events", { runId, choiceId });
    if (d.status !== 200) return d;
  }
  return portal(cookie, "/api/events", { runId, complete: true, shift });
}
async function portal(cookie, path, body, extra = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { cookie, ...(body === undefined ? {} : { "content-type": "application/json", origin: BASE }), ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* csv or html */
  }
  return { status: r.status, json, text, headers: r.headers };
}
async function v1(key, path, init = {}) {
  const r = await fetch(`${BASE}/api/v1${path}`, { ...init, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(init.headers ?? {}) } });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* csv */
  }
  return { status: r.status, json, text, headers: r.headers };
}

/* ------------------------------------------------------------------ tenants */

const owner = await signIn("owner@dryrun-qa.example");
const pA = (await portal(owner, "/api/partner", { action: "create", name: "Copperline Networks" })).json;
const pB = (await portal(owner, "/api/partner", { action: "create", name: "Larkspur Managed IT" })).json;
await portal(owner, "/api/owner", { action: "addAdmin", account: `p:${pA.id}`, email: "admin@copperline-qa.example" });
await portal(owner, "/api/owner", { action: "addAdmin", account: `p:${pB.id}`, email: "admin@larkspur-qa.example" });
const adminA = await signIn("admin@copperline-qa.example");
const adminB = await signIn("admin@larkspur-qa.example");
check("partners created", !!pA?.id && !!pB?.id);
// Local test data: both invented partners are on an active plan, so client orgs skip the pilot limits.
for (const p of [pA, pB])
  sql(`INSERT INTO subscriptions (id, partner_id, plan, seats, status, created_at) VALUES ('s_qa_${p.id}', '${p.id}', 'msp', NULL, 'active', ${Date.now()})`);

const mk = async (cookie, partnerId, name, domain) => (await portal(cookie, "/api/partner", { action: "createOrg", partnerId, name, domain })).json;
const kittredge = await mk(adminA, pA.id, "Kittredge Freight", "kittredgefreight-qa.com");
const pinecrest = await mk(adminA, pA.id, "Pinecrest Credit Union", "pinecrestcu-qa.com");
const summit = await mk(adminA, pA.id, "Summit Orthopedics", "summitortho-qa.com");
const larkClient = await mk(adminB, pB.id, "Harrow Dental", "harrowdental-qa.com");
check("client orgs created", [kittredge, pinecrest, summit, larkClient].every((o) => o?.id), JSON.stringify([kittredge, pinecrest, summit, larkClient]));

const directAdmin = await signIn("it@bayfield-qa.com");
const direct = (await portal(directAdmin, "/api/org", { action: "create", name: "Bayfield Veterinary", domain: "bayfield-qa.com" })).json;
check("direct customer org created", !!direct?.id);

// Webhooks first (so the first overdue scan sees them).
const hookA = await portal(adminA, "/api/integrations", {
  action: "createWebhook",
  partnerId: pA.id,
  url: `http://127.0.0.1:${HOOK_PORT}/copperline`,
  events: ["learner.enrolled", "learner.removed", "learner.shift_completed", "client.overdue", "client.completed", "evidence.ready"],
});
check("webhook created, secret shown once", hookA.status === 200 && /^whsec_[A-Za-z0-9]{40}$/.test(hookA.json?.secret ?? ""), hookA.text);
const secretA = hookA.json.secret;
const hookB = await portal(adminB, "/api/integrations", { action: "createWebhook", partnerId: pB.id, url: `http://127.0.0.1:${HOOK_PORT}/larkspur`, events: ["learner.enrolled", "learner.shift_completed"] });
const hookFail = await portal(adminA, "/api/integrations", { action: "createWebhook", partnerId: pA.id, url: `http://127.0.0.1:${HOOK_PORT}/fail`, events: ["learner.enrolled"] });
check("second and failing endpoints created", hookB.status === 200 && hookFail.status === 200);

// SSRF and bad URLs are refused (the dev flag only allows 127.0.0.1 receivers, not these).
for (const url of ["https://169.254.169.254/latest/meta-data/", "http://hooks.copperline-qa.net/x", "https://10.0.0.5/hook", "https://[::1]/hook", "https://user:pw@hooks.copperline-qa.net/", "https://intranet/hook", "https://2130706433/", "ftp://hooks.copperline-qa.net/"]) {
  const r = await portal(adminA, "/api/integrations", { action: "createWebhook", partnerId: pA.id, url, events: ["learner.enrolled"] });
  check(`webhook URL refused: ${url}`, r.status === 400, `${r.status} ${r.text}`);
}

// Webhook GET never shows secrets.
const intA = await portal(adminA, `/api/integrations?partner=${pA.id}`);
check("integrations list has no secrets", intA.status === 200 && !intA.text.includes(secretA) && !/whsec_[A-Za-z0-9]{40}/.test(intA.text) && !intA.text.includes('"secret"'));
check("partner B can't read partner A's integrations", (await portal(adminB, `/api/integrations?partner=${pA.id}`)).status === 403);

/* ------------------------------------------------------------------ keys */

const newKey = async (cookie, scope, name) => portal(cookie, "/api/integrations", { action: "createKey", name, ...scope });
const kA = await newKey(adminA, { partnerId: pA.id }, "ConnectWise billing sync");
check("partner key created with prefix", kA.status === 200 && /^drc_live_[A-Za-z0-9]{40}$/.test(kA.json?.key ?? ""), kA.text);
const keyA = kA.json.key;
const keyB = (await newKey(adminB, { partnerId: pB.id }, "Halo sync")).json.key;
const keyDirect = (await newKey(directAdmin, { orgId: direct.id }, "Internal dashboard")).json?.key;
check("direct-customer org key created", /^drc_live_/.test(keyDirect ?? ""));
check("partner admin can't make an org key for a client org", (await newKey(adminA, { orgId: kittredge.id }, "x")).status === 403);
check("partner B can't make a key for partner A", (await newKey(adminB, { partnerId: pA.id }, "x")).status === 403);
check("learner-less user can't make a key for a direct org they don't admin", (await newKey(adminA, { orgId: direct.id }, "x")).status === 403);
check("key list shows only last4, never the key", !(await portal(adminA, `/api/integrations?partner=${pA.id}`)).text.includes(keyA));
const dbKeys = sql("SELECT key_hash, last4 FROM api_keys");
check("database stores only hashes", dbKeys.length >= 3 && dbKeys.every((k) => /^[0-9a-f]{64}$/.test(k.key_hash)) && !JSON.stringify(dbKeys).includes(keyA.slice(9, 30)));

/* ------------------------------------------------------------------ people and events */

const invite = async (cookie, orgId, emails) => portal(cookie, "/api/org", { action: "invite", orgId, emails: emails.join(",") });
// Kittredge: a sprint already past due (overdue). Summit: a sprint due later, one learner (will complete).
await portal(adminA, "/api/org", { action: "campaign", orgId: kittredge.id, shifts: [], pace: "sprint", windowDays: 14, dueAt: "2026-11-01T00:00:00Z" });
await portal(adminA, "/api/org", { action: "campaign", orgId: summit.id, shifts: [], pace: "sprint", windowDays: 28 });
received.length = 0;
const inv = await invite(adminA, kittredge.id, ["dana.ruiz@kittredgefreight-qa.com", "lee.hart@kittredgefreight-qa.com", "sam.okafor@kittredgefreight-qa.com"]);
check("invites sent", inv.status === 200 && inv.json.invited.length === 3, inv.text);
await invite(adminA, pinecrest.id, ["teller1@pinecrestcu-qa.com", "teller2@pinecrestcu-qa.com"]);
await invite(adminA, summit.id, ["priya.nair@summitortho-qa.com"]);
await invite(adminB, larkClient.id, ["front.desk@harrowdental-qa.com"]);
await invite(directAdmin, direct.id, ["vet.tech@bayfield-qa.com"]);
await sleep(1500);
const enrolledA = received.filter((r) => r.path === "/copperline" && r.headers["x-drc-event"] === "learner.enrolled");
check("learner.enrolled delivered to the MSP (6 people)", enrolledA.length === 6, `${enrolledA.length}`);
check("partner B's endpoint got only its own client's enrollment", received.filter((r) => r.path === "/larkspur").length === 1 && received.filter((r) => r.path === "/larkspur").every((r) => JSON.parse(r.body).data.client.id === larkClient.id));
check("no cross-tenant events to A", enrolledA.every((r) => [kittredge.id, pinecrest.id, summit.id].includes(JSON.parse(r.body).data.client.id)));
const sigOk = await Promise.all(enrolledA.map((r) => verifySignature(r.headers["x-drc-signature"], r.body, secretA)));
check("every delivery signature verifies with the endpoint secret", sigOk.length > 0 && sigOk.every(Boolean));
check("signature fails with another secret", !(await verifySignature(enrolledA[0].headers["x-drc-signature"], enrolledA[0].body, hookB.json.secret)));
const ev = JSON.parse(enrolledA[0].body);
check("event envelope: id, type, created (ISO), data", /^evt_/.test(ev.id) && ev.type === "learner.enrolled" && !Number.isNaN(Date.parse(ev.created)) && ev.data.learner.email && enrolledA[0].headers["x-drc-delivery"]?.startsWith("dlv_"));

// Summit's only learner plays all five core shifts.
const priya = await signIn("priya.nair@summitortho-qa.com");
received.length = 0;
for (const shift of ["monday", "tuesday", "wednesday", "thursday", "friday"]) {
  const r = await playShift(priya, shift, `run-${shift}-00001`);
  if (r.status !== 200) check(`complete ${shift}`, false, r.text);
}
await sleep(2000);
const types = received.filter((r) => r.path === "/copperline").map((r) => r.headers["x-drc-event"]);
check("learner.shift_completed x5", types.filter((t) => t === "learner.shift_completed").length === 5, types.join(","));
check("client.completed once", types.filter((t) => t === "client.completed").length === 1, types.join(","));
check("evidence.ready on completion", types.filter((t) => t === "evidence.ready").length === 1, types.join(","));
// A Kittredge learner does Monday only.
const dana = await signIn("dana.ruiz@kittredgefreight-qa.com");
await playShift(dana, "monday", "run-dana-mon-001");
// A bare completion (no decisions) is refused and emits nothing.
check("bare completion refused", (await portal(dana, "/api/events", { runId: "run-dana-bare-01", complete: true, shift: "tuesday" })).status === 403);

/* ------------------------------------------------------------------ the API */

const me = await v1(keyA, "/me");
check("GET /me", me.status === 200 && me.json.owner.type === "partner" && me.json.owner.id === pA.id && me.json.scopes.join() === "read" && !me.text.includes(keyA));
check("X-Request-Id on success", /^req_/.test(me.headers.get("x-request-id") ?? ""));
check("rate limit headers", me.headers.get("x-ratelimit-limit") === "120" && Number(me.headers.get("x-ratelimit-remaining")) <= 119);

const clients = await v1(keyA, "/clients");
const ids = clients.json?.data.map((c) => c.id) ?? [];
check("GET /clients lists exactly partner A's clients", clients.status === 200 && ids.length === 3 && [kittredge.id, pinecrest.id, summit.id].every((i) => ids.includes(i)), clients.text.slice(0, 300));
const k = clients.json.data.find((c) => c.id === kittredge.id);
const s = clients.json.data.find((c) => c.id === summit.id);
check("Kittredge is overdue with due_at in the past", k.status === "overdue" && Date.parse(k.due_at) < Date.now() && k.active_learners === 3, JSON.stringify(k));
check("Summit is complete at 100%", s.status === "complete" && s.completion_percent === 100, JSON.stringify(s));
check("ISO timestamps", !Number.isNaN(Date.parse(k.created_at)) && k.created_at.endsWith("Z"));
const p1 = await v1(keyA, "/clients?limit=2");
const p2 = await v1(keyA, `/clients?limit=2&cursor=${p1.json.next_cursor}`);
check("cursor pagination", p1.json.data.length === 2 && p1.json.has_more && p2.json.data.length === 1 && !p2.json.has_more && p2.json.next_cursor === null && !p1.json.data.some((c) => c.id === p2.json.data[0].id));
check("bad limit -> 400 invalid_request", (await v1(keyA, "/clients?limit=500")).json?.error?.type === "invalid_request");
check("bad cursor -> 400", (await v1(keyA, "/clients?cursor=***")).status === 400);

const one = await v1(keyA, `/clients/${kittredge.id}`);
check("GET /clients/{id}", one.status === 200 && one.json.id === kittredge.id && one.json.name === "Kittredge Freight");
const people = await v1(keyA, `/clients/${kittredge.id}/people`);
check("GET /clients/{id}/people", people.status === 200 && people.json.data.length === 3 && people.json.data.every((p) => p.email && Array.isArray(p.shifts)), people.text.slice(0, 300));
const danaRow = people.json.data.find((p) => p.email === "dana.ruiz@kittredgefreight-qa.com");
check("per-shift status", danaRow?.shifts.find((x) => x.id === "monday")?.status === "complete" && danaRow.status === "in_progress", JSON.stringify(danaRow));
check("people ?status filter", (await v1(keyA, `/clients/${kittredge.id}/people?status=not_started`)).json.data.length === 2);
const prog = await v1(keyA, `/clients/${kittredge.id}/progress`);
check("GET /clients/{id}/progress", prog.status === 200 && prog.json.shifts.find((x) => x.id === "monday").completed === 1 && prog.json.learners === 3, prog.text.slice(0, 300));
const evd = await v1(keyA, `/clients/${summit.id}/evidence`);
check("GET /clients/{id}/evidence", evd.status === 200 && evd.json.totals.shifts_completed === 5 && evd.json.evidence_pack.url.endsWith("/evidence/pack"), evd.text.slice(0, 300));
const pack = await v1(keyA, evd.json.evidence_pack.url.replace("/api/v1", ""));
check("GET evidence pack (JSON)", pack.status === 200 && pack.json.object === "evidence_pack" && pack.json.people.length === 1);
const csv = await v1(keyA, evd.json.decision_log.url.replace("/api/v1", ""));
check("GET decisions.csv", csv.status === 200 && csv.headers.get("content-type").startsWith("text/csv") && csv.text.startsWith("timestamp,email") && csv.text.split("\n").length >= 7);
const usage = await v1(keyA, "/usage");
check("GET /usage", usage.status === 200 && usage.json.totals.active_learners === 6 && usage.json.data.find((u) => u.client_id === pinecrest.id).active_learners === 2 && /^\d{4}-\d{2}-\d{2}$/.test(usage.json.as_of_date), usage.text.slice(0, 300));
const hooks = await v1(keyA, "/webhooks");
check("GET /webhooks (no secrets)", hooks.status === 200 && hooks.json.data.length === 2 && !hooks.text.includes(secretA) && hooks.json.data.every((w) => /^whsec_…/.test(w.secret)));
check("POST /webhooks -> 403 insufficient_scope", (await v1(keyA, "/webhooks", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json?.error?.type === "insufficient_scope");
check("DELETE /webhooks/{id} -> 403", (await v1(keyA, `/webhooks/${hookA.json.webhook.id}`, { method: "DELETE" })).status === 403);
check("POST /clients -> 405", (await v1(keyA, "/clients", { method: "POST" })).status === 405);
check("unknown endpoint -> 404 not_found", (await v1(keyA, "/nope")).json?.error?.type === "not_found");

/* ------------------------------------------------------------------ tenancy */

const foreign = [larkClient.id, direct.id];
for (const id of foreign)
  for (const sub of ["", "/people", "/progress", "/evidence", "/evidence/pack", "/evidence/decisions.csv"]) {
    const r = await v1(keyA, `/clients/${id}${sub}`);
    check(`partner A key denied ${id === direct.id ? "direct org" : "partner B client"}${sub || " (detail)"}`, r.status === 404 && r.json?.error?.type === "not_found" && !r.text.includes("Harrow") && !r.text.includes("Bayfield"));
  }
const clientsB = await v1(keyB, "/clients");
check("partner B key sees only its client", clientsB.json.data.length === 1 && clientsB.json.data[0].id === larkClient.id);
check("partner B key denied A's client", (await v1(keyB, `/clients/${kittredge.id}/people`)).status === 404);
check("partner B usage excludes A", (await v1(keyB, "/usage")).json.totals.active_learners === 1);
const dClients = await v1(keyDirect, "/clients");
check("org key sees only its own org", dClients.json.data.length === 1 && dClients.json.data[0].id === direct.id);
check("org key /me says organization", (await v1(keyDirect, "/me")).json.owner.type === "organization");
check("org key denied partner clients", (await v1(keyDirect, `/clients/${kittredge.id}`)).status === 404 && (await v1(keyDirect, `/clients/${larkClient.id}/evidence`)).status === 404);
check("org key people works for own org", (await v1(keyDirect, `/clients/${direct.id}/people`)).json.data.length === 1);
check("org key usage only its org", (await v1(keyDirect, "/usage")).json.totals.active_learners === 1);
check("org key can't see partner webhooks", (await v1(keyDirect, "/webhooks")).json.data.length === 0);

/* ------------------------------------------------------------------ auth edge cases */

const noAuth = await v1(null, "/me");
check("no key -> 401 authentication_required + WWW-Authenticate + request id", noAuth.status === 401 && noAuth.json.error.type === "authentication_required" && noAuth.headers.get("www-authenticate")?.startsWith("Bearer") && /^req_/.test(noAuth.json.error.request_id));
check("garbage key -> 401 invalid_api_key", (await v1("drc_live_nope", "/me")).json?.error?.type === "invalid_api_key");
check("unknown well-formed key -> 401", (await v1("drc_live_" + "A".repeat(40), "/me")).status === 401);
const inQuery = await v1(null, `/me?api_key=${keyA}`);
check("key in query string -> 400", inQuery.status === 400 && inQuery.json.error.type === "invalid_request");
check("key in query string refused even with a header", (await v1(keyA, `/clients?token=${keyA}`)).status === 400);
check("session cookie alone doesn't work on /api/v1", (await portal(adminA, "/api/v1/me")).status === 401);
check("Basic auth refused", (await v1(null, "/me", { headers: { authorization: `Basic ${btoa(keyA + ":")}` } })).status === 401);

/* ------------------------------------------------------------------ apiGuard */

const evil = { origin: "https://evil.example", "sec-fetch-site": "cross-site" };
check("cross-site cookie POST to /api/integrations blocked", (await portal(adminA, "/api/integrations", { action: "createKey", partnerId: pA.id, name: "csrf" }, evil)).status === 403);
check("cross-site cookie POST to /api/org still blocked", (await portal(adminA, "/api/org", { action: "settings", orgId: kittredge.id, leaderboardEnabled: false }, evil)).status === 403);
const crossNoBearer = await fetch(`${BASE}/api/v1/webhooks`, { method: "POST", headers: { cookie: adminA, ...evil } });
check("cross-site POST to /api/v1 without a Bearer key blocked by apiGuard", crossNoBearer.status === 403 && (await crossNoBearer.json()).error === "Cross-site requests aren't allowed.");
const serverPost = await v1(keyA, "/webhooks", { method: "POST", body: "{}" });
check("server POST with Bearer (no Origin) reaches the API", serverPost.json?.error?.type === "insufficient_scope");
check("no CORS headers", !(await fetch(`${BASE}/api/v1/me`, { headers: { authorization: `Bearer ${keyA}`, origin: "https://evil.example" } })).headers.get("access-control-allow-origin"));

/* ------------------------------------------------------------------ overdue, removal, test event, retries */

// The first API call above already ran the overdue scan (no cron locally): Kittredge was past due by then.
const overdue = sql(`SELECT payload, status FROM webhook_deliveries WHERE event_type = 'client.overdue'`);
const od = overdue[0] ? JSON.parse(overdue[0].payload) : null;
check("client.overdue emitted once, for Kittredge, and delivered", overdue.length === 1 && overdue[0].status === "delivered" && od.data.client.id === kittredge.id && od.data.unfinished === 3 && od.data.overdue_learners.length === 3, JSON.stringify(overdue));
sql("DELETE FROM api_state WHERE k = 'overdue_scan'");
received.length = 0;
await v1(keyA, "/me");
await sleep(2000);
check("client.overdue not repeated for the same due date", received.filter((r) => r.headers["x-drc-event"] === "client.overdue").length === 0);

received.length = 0;
const memb = sql(`SELECT m.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = 'teller2@pinecrestcu-qa.com' AND m.role = 'learner'`)[0];
const rm = await portal(owner, "/api/owner", { action: "removeMember", account: `p:${pA.id}`, membershipId: memb.id });
await sleep(1500);
const removed = received.filter((r) => r.headers["x-drc-event"] === "learner.removed");
check("learner.removed emitted", rm.status === 200 && removed.length === 1 && JSON.parse(removed[0].body).data.active_learners === 1, `${rm.status} ${rm.text}`);
check("usage drops after removal", (await v1(keyA, "/usage")).json.data.find((u) => u.client_id === pinecrest.id).active_learners === 1);

received.length = 0;
const test = await portal(adminA, "/api/integrations", { action: "testWebhook", partnerId: pA.id, id: hookA.json.webhook.id });
check("Send test event delivered", test.json?.status === "delivered" && test.json.httpStatus === 200 && received.some((r) => r.headers["x-drc-event"] === "webhook.test"), test.text);
check("test event signature verifies", await verifySignature(received.find((r) => r.headers["x-drc-event"] === "webhook.test").headers["x-drc-signature"], received.find((r) => r.headers["x-drc-event"] === "webhook.test").body, secretA));

// The /fail endpoint answered 500 to every enrollment: those are pending with backoff.
const failing = sql(`SELECT status, attempts, next_attempt_at, last_status FROM webhook_deliveries WHERE endpoint_id = '${hookFail.json.webhook.id}'`);
check("failed deliveries queued for retry with backoff", failing.length === 6 && failing.every((d) => d.status === "pending" && d.attempts === 1 && d.last_status === 500 && d.next_attempt_at > Date.now() + 30_000), JSON.stringify(failing[0]));
// Move it to a working URL path and make the retries due; API traffic picks them up.
sql(`UPDATE webhook_endpoints SET url = 'http://127.0.0.1:${HOOK_PORT}/recovered' WHERE id = '${hookFail.json.webhook.id}'`);
sql(`UPDATE webhook_deliveries SET next_attempt_at = 0 WHERE endpoint_id = '${hookFail.json.webhook.id}'`);
received.length = 0;
await v1(keyA, "/me");
await sleep(2500);
const after = sql(`SELECT status, attempts FROM webhook_deliveries WHERE endpoint_id = '${hookFail.json.webhook.id}'`);
check("retries deliver on the next tick", after.every((d) => d.status === "delivered" && d.attempts === 2) && received.filter((r) => r.path === "/recovered").length === 6, JSON.stringify(after));
const log = await portal(adminA, `/api/integrations?partner=${pA.id}`);
check("delivery log visible in the portal", log.json.deliveries.length > 5 && log.json.webhooks.some((w) => w.lastStatus === 200));

// Pause cancels queued deliveries.
await portal(adminA, "/api/integrations", { action: "updateWebhook", partnerId: pA.id, id: hookA.json.webhook.id, active: false });
received.length = 0;
await invite(adminA, pinecrest.id, ["teller3@pinecrestcu-qa.com"]);
await sleep(1500);
check("paused endpoint gets nothing", received.filter((r) => r.path === "/copperline").length === 0);
await portal(adminA, "/api/integrations", { action: "updateWebhook", partnerId: pA.id, id: hookA.json.webhook.id, active: true });

/* ------------------------------------------------------------------ revocation and rate limits */

const extra = (await newKey(adminA, { partnerId: pA.id }, "Temporary")).json;
check("new key works", (await v1(extra.key, "/me")).status === 200);
const rv = await portal(adminA, "/api/integrations", { action: "revokeKey", partnerId: pA.id, id: extra.created.id });
check("revoke", rv.status === 200);
const revoked = await v1(extra.key, "/me");
check("revoked key -> 401 invalid_api_key", revoked.status === 401 && revoked.json.error.type === "invalid_api_key");
check("partner B can't revoke A's key", (await portal(adminB, "/api/integrations", { action: "revokeKey", partnerId: pB.id, id: kA.json.created.id })).status === 404 && (await v1(keyA, "/me")).status === 200);

const rlKey = (await newKey(adminA, { partnerId: pA.id }, "Rate limit test")).json.key;
// Start at the beginning of a window so the burst fits in one.
const msLeft = 60_000 - (Date.now() % 60_000);
if (msLeft < 20_000) await sleep(msLeft + 200);
let first429 = null;
let lastOk = null;
for (let i = 1; i <= 125; i++) {
  const r = await fetch(`${BASE}/api/v1/me`, { headers: { authorization: `Bearer ${rlKey}` } });
  if (r.status === 429 && !first429) first429 = { i, retry: r.headers.get("retry-after"), body: await r.json(), remaining: r.headers.get("x-ratelimit-remaining") };
  else if (r.status === 200) lastOk = i;
  else await r.arrayBuffer();
}
check("rate limit: 120 ok then 429 with Retry-After", lastOk === 120 && first429?.i === 121 && Number(first429.retry) >= 1 && first429.body.error.type === "rate_limited" && first429.remaining === "0", JSON.stringify({ lastOk, first429 }));
check("rate limit is per key (other key unaffected)", (await v1(keyA, "/me")).status === 200);

/* ------------------------------------------------------------------ audit and deletion */

const audits = sql("SELECT action, target FROM audit_log WHERE area = 'integrations' ORDER BY at");
const acts = new Set(audits.map((a) => a.action));
check("audit log: key create/revoke, webhook create/update/test", ["api_key.create", "api_key.revoke", "webhook.create", "webhook.update", "webhook.test"].every((a) => acts.has(a)), [...acts].join(","));
check("audit log holds no secrets", !JSON.stringify(audits).includes("drc_live_") || !JSON.stringify(audits).match(/drc_live_[A-Za-z0-9]{40}/));
check("audit log holds no whsec", !/whsec_[A-Za-z0-9]{40}/.test(JSON.stringify(sql("SELECT * FROM audit_log"))));
const del = await portal(adminA, "/api/integrations", { action: "deleteWebhook", partnerId: pA.id, id: hookFail.json.webhook.id });
check("delete webhook", del.status === 200 && sql(`SELECT COUNT(*) AS n FROM webhook_deliveries WHERE endpoint_id = '${hookFail.json.webhook.id}'`)[0].n === 0);
check("delete audited", sql("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'webhook.delete'")[0].n === 1);

server.close();
console.log(`\n${results.length - failures}/${results.length} checks passed`);
// Hand the keys to the screenshot step through the environment of the caller, if wanted.
if (process.env.PRINT_IDS) console.log(JSON.stringify({ partnerA: pA.id, kittredge: kittredge.id, direct: direct.id }));
process.exit(failures ? 1 : 0);
