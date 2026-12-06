// End-to-end check of PSA billing sync, overdue tickets and learner removal against a local Worker and the mock PSAs
// (scripts/psa-mocks.mjs). Invented data only. It starts everything itself:
//
//   DEPLOY_TARGET=cloudflare npm run build
//   node --experimental-strip-types scripts/psa-e2e.mjs
//
// Two Worker runs on the same fresh database: first without WEBHOOK_SECRETS_KEY (credentials must be refused), then
// with it. Prints one line per check and exits non-zero if any fail.
import { spawn, execFileSync } from "node:child_process";
import { rmSync, openSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { startMocks, CREDS } from "./psa-mocks.mjs";
import { choicesFor, useSignInLink as postSignInLink } from "./e2e-helpers.mjs";

const PORT = Number(process.env.PORT ?? 8866);
const BASE = `http://127.0.0.1:${PORT}`;
const PERSIST = process.env.PERSIST ?? "/tmp/wst-psa";
const CW = "http://127.0.0.1:9931";
const AT = "http://127.0.0.1:9932";
const HALO = "http://127.0.0.1:9933";
const KEY = randomBytes(32).toString("base64");
let failures = 0;
function check(name, ok, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail && !ok ? `  -> ${String(detail).slice(0, 600)}` : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { ...process.env, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" };

function sql(command) {
  const out = execFileSync("npx", ["wrangler", "d1", "execute", "dryrun-portal", "--local", "--persist-to", PERSIST, "-c", ".output/server/wrangler.json", "--json", "--command", command], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env });
  return JSON.parse(out)[0].results;
}

let worker = null;
async function startWorker(vars) {
  const args = ["wrangler", "dev", "-c", ".output/server/wrangler.json", "--local", "--port", String(PORT), "--persist-to", PERSIST, "--var", "OWNER_EMAILS:owner@dryrun-qa.example", "--var", "DRC_DEV_LOCAL_PSA:1", "--var", "PSA_SYNC_HOUR_UTC:0"];
  for (const [k, v] of Object.entries(vars)) args.push("--var", `${k}:${v}`);
  // Output goes straight to a file: a pipe we don't drain while execFileSync blocks would stall (and kill) the worker.
  const logFile = process.env.WORKER_LOG ?? "/tmp/psa-e2e-worker.log";
  const fd = openSync(logFile, "a");
  worker = spawn("npx", args, { env, stdio: ["ignore", fd, fd], detached: true });
  const log = () => readFileSync(logFile, "utf8");
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    try {
      if ((await fetch(`${BASE}/`, { signal: AbortSignal.timeout(2000) })).status < 500) return;
    } catch {
      /* not yet */
    }
  }
  throw new Error(`worker didn't start:\n${log().slice(-2000)}`);
}
async function stopWorker() {
  if (!worker) return;
  const w = worker;
  worker = null;
  // npx -> wrangler -> workerd: signal the whole process group.
  try {
    process.kill(-w.pid, "SIGINT");
  } catch {
    /* gone */
  }
  await Promise.race([new Promise((r) => w.once("exit", r)), sleep(5000)]);
  try {
    process.kill(-w.pid, "SIGKILL");
  } catch {
    /* gone */
  }
  // Wait until nothing answers on the port any more, so the next run can't talk to this one.
  for (let i = 0; i < 40; i++) {
    try {
      await fetch(`${BASE}/`, { signal: AbortSignal.timeout(1000) });
      await sleep(500);
    } catch {
      break;
    }
  }
  try {
    execFileSync("pkill", ["-f", `port ${PORT} --persist`], { stdio: "ignore" });
  } catch {
    /* none left */
  }
  await sleep(1000);
}

async function signIn(email) {
  const r = await send(`${BASE}/api/auth/request`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ email }) });
  const { devLink } = await r.json();
  // A link's GET only asks "Sign in as …?"; the POST from that page signs in (#86).
  const { cookie } = await postSignInLink(BASE, devLink.replace(/^http:\/\/(localhost|127\.0\.0\.1):\d+/, BASE));
  if (!cookie) throw new Error(`sign-in failed for ${email}`);
  return cookie;
}
// A keep-alive socket the Worker closed while we were busy (slow wrangler d1 calls) fails before the request is sent:
// retry that once.
async function send(url, init) {
  try {
    return await fetch(url, init);
  } catch (err) {
    if (!["UND_ERR_SOCKET", "EPIPE", "ECONNRESET"].includes(err?.cause?.code)) throw err;
    return fetch(url, init);
  }
}
async function portal(cookie, path, body) {
  const r = await send(`${BASE}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { cookie, ...(body === undefined ? {} : { "content-type": "application/json", origin: BASE }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* html */
  }
  return { status: r.status, json, text };
}
const mock = async (base, path, body) => (await send(`${base}/__mock/${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) })).json();
const psa = (cookie, partnerId, action, extra = {}) => portal(cookie, "/api/psa", { action, partnerId, ...extra });
const tick = async () => {
  sql("DELETE FROM api_state WHERE k = 'overdue_scan'");
  const r = await send(`${BASE}/cdn-cgi/local/scheduled?cron=${encodeURIComponent("*/5 * * * *")}`);
  await sleep(1500);
  return r.status;
};

/* ------------------------------------------------------------------ setup */

rmSync(PERSIST, { recursive: true, force: true });
for (const f of execFileSync("ls", ["migrations-d1"], { encoding: "utf8" }).trim().split("\n"))
  execFileSync("npx", ["wrangler", "d1", "execute", "dryrun-portal", "--local", "--persist-to", PERSIST, "-c", ".output/server/wrangler.json", "--file", `migrations-d1/${f}`], { stdio: "ignore", env });
const mocks = await startMocks();
process.on("uncaughtException", (e) => {
  console.error(e);
  if (worker) process.kill(-worker.pid, "SIGKILL");
  process.exit(2);
});
process.on("unhandledRejection", (e) => {
  console.error(e);
  if (worker) process.kill(-worker.pid, "SIGKILL");
  process.exit(2);
});

// Phase 1: no encryption key. Credentials must be refused, with a clear message, and nothing stored.
await startWorker({});
let owner = await signIn("owner@dryrun-qa.example");
const pA = (await portal(owner, "/api/partner", { action: "create", name: "Copperline Networks" })).json;
const pB = (await portal(owner, "/api/partner", { action: "create", name: "Juniper Ridge IT" })).json;
const pC = (await portal(owner, "/api/partner", { action: "create", name: "Harbor Point Technology" })).json;
for (const [p, email] of [
  [pA, "admin@copperline.example"],
  [pB, "admin@juniperridge.example"],
  [pC, "admin@harborpoint.example"],
]) {
  await portal(owner, "/api/owner", { action: "addAdmin", account: `p:${p.id}`, email });
  sql(`INSERT INTO subscriptions (id, partner_id, plan, seats, status, created_at) VALUES ('s_qa_${p.id}', '${p.id}', 'msp', NULL, 'active', ${Date.now()})`);
}
let adminA = await signIn("admin@copperline.example");
const noKey = await psa(adminA, pA.id, "connect", { kind: "connectwise", url: CW, ...CREDS.connectwise });
check("no WEBHOOK_SECRETS_KEY: connect refused with a clear message", noKey.status === 409 && /encrypt/i.test(noKey.json?.error ?? ""), noKey.text);
const stored0 = (() => {
  try {
    return sql("SELECT COUNT(*) AS n FROM psa_connections")[0].n;
  } catch {
    return 0; // the table isn't even created: the request stopped before any PSA work
  }
})();
check("no WEBHOOK_SECRETS_KEY: nothing stored, nothing sent to the PSA", stored0 === 0 && (await mock(CW, "requests")).length === 0);
check("GET reports the key isn't ready", (await portal(adminA, `/api/psa?partner=${pA.id}`)).json?.keyReady === false);
await stopWorker();

// Phase 2: with the key.
await startWorker({ WEBHOOK_SECRETS_KEY: KEY });
owner = await signIn("owner@dryrun-qa.example");
adminA = await signIn("admin@copperline.example");
const adminB = await signIn("admin@juniperridge.example");
const adminC = await signIn("admin@harborpoint.example");
const mk = async (cookie, partnerId, name, domain) => (await portal(cookie, "/api/partner", { action: "createOrg", partnerId, name, domain })).json;
const kittredge = await mk(adminA, pA.id, "Kittredge Freight", "kittredge.example");
const pinecrest = await mk(adminA, pA.id, "Pinecrest Credit Union", "pinecrest.example");
const summitB = await mk(adminB, pB.id, "Summit Orthopedics", "summitortho.example");
const kittC = await mk(adminC, pC.id, "Kittredge Freight (East)", "kittredge-east.example");
check("clients created", [kittredge, pinecrest, summitB, kittC].every((o) => o?.id), JSON.stringify([kittredge, pinecrest, summitB, kittC]));
const invite = (cookie, orgId, emails) => portal(cookie, "/api/org", { action: "invite", orgId, emails: emails.join(",") });
// Kittredge: a sprint already past due (overdue). Everyone else: due later.
await portal(adminA, "/api/org", { action: "campaign", orgId: kittredge.id, shifts: [], pace: "sprint", windowDays: 14, dueAt: "2026-11-01T00:00:00Z" });
await portal(adminC, "/api/org", { action: "campaign", orgId: kittC.id, shifts: [], pace: "sprint", windowDays: 14, dueAt: "2026-11-01T00:00:00Z" });
await portal(adminB, "/api/org", { action: "campaign", orgId: summitB.id, shifts: [], pace: "sprint", windowDays: 14, dueAt: "2026-11-01T00:00:00Z" });
const kInv = await invite(adminA, kittredge.id, ["dana.ruiz@kittredge.example", "lee.hart@kittredge.example", "sam.okafor@kittredge.example", "ari.cole@kittredge.example"]);
check("Kittredge learners invited", kInv.status === 200 && kInv.json.invited.length === 4, kInv.text);
await invite(adminA, pinecrest.id, ["teller1@pinecrest.example", "teller2@pinecrest.example", "teller3@pinecrest.example"]);
await invite(adminB, summitB.id, ["front.desk@summitortho.example", "billing@summitortho.example"]);
await invite(adminC, kittC.id, ["dock1@kittredge-east.example", "dock2@kittredge-east.example", "dock3@kittredge-east.example"]);

/** A real finished shift: a decision for every beat, then the completion (a bare completion no longer counts, #86). */
async function finish(session, runId, shift) {
  for (const choiceId of choicesFor(shift)) await portal(session, "/api/events", { runId, choiceId });
  return portal(session, "/api/events", { runId, complete: true, shift });
}

/* ------------------------------------------------------------------ remove learner */

const people = (orgId) => sql(`SELECT u.id, u.email, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = '${orgId}'`);
const ari = people(kittredge.id).find((p) => p.email === "ari.cole@kittredge.example");
const ariSession = await signIn("ari.cole@kittredge.example");
await finish(ariSession, "run-ari-mon-00001", "monday");
await sleep(500);
const ariEvents = sql(`SELECT COUNT(*) AS n FROM events WHERE user_id = '${ari.id}'`)[0].n;
check("partner B can't remove partner A's learner", (await portal(adminB, "/api/people", { action: "remove", orgId: kittredge.id, userIds: [ari.id] })).status === 403);
const rm = await portal(adminA, "/api/people", { action: "remove", orgId: kittredge.id, userIds: [ari.id] });
check("partner admin removes a learner", rm.status === 200 && rm.json.removed.length === 1 && !people(kittredge.id).some((p) => p.id === ari.id), rm.text);
check("removal keeps their training records (evidence)", ariEvents > 0 && sql(`SELECT COUNT(*) AS n FROM events WHERE user_id = '${ari.id}'`)[0].n === ariEvents);
check("removal clears their assignments (no more reminders or due dates)", sql(`SELECT COUNT(*) AS n FROM assignments WHERE user_id = '${ari.id}' AND org_id = '${kittredge.id}'`)[0].n === 0);
check("removal is audit-logged", sql(`SELECT COUNT(*) AS n FROM audit_log WHERE area = 'org' AND action = 'learner.remove' AND target LIKE '%${ari.id}%'`)[0].n === 1);
check("a learner who isn't there is skipped, not an error", (await portal(adminA, "/api/people", { action: "remove", orgId: kittredge.id, userIds: [ari.id] })).json?.skipped?.length === 1);
check("remove is same-origin only", (await send(`${BASE}/api/people`, { method: "POST", headers: { cookie: adminA, "content-type": "application/json", origin: "https://evil.example", "sec-fetch-site": "cross-site" }, body: JSON.stringify({ action: "remove", orgId: kittredge.id, userIds: ["x"] }) })).status === 403);
// A direct customer: its own admin can remove learners but not the last admin.
const directAdmin = await signIn("it@bayfield.example");
const direct = (await portal(directAdmin, "/api/org", { action: "create", name: "Bayfield Veterinary", domain: "bayfield.example" })).json;
if (direct?.id) {
  sql(`INSERT INTO subscriptions (id, org_id, plan, seats, status, created_at) VALUES ('s_qa_${direct.id}', '${direct.id}', 'team', 50, 'active', ${Date.now()})`);
  await invite(directAdmin, direct.id, ["it@bayfield.example", "vet.tech@bayfield.example", "front@bayfield.example"]);
  const dp = people(direct.id);
  const itId = dp.find((p) => p.email === "it@bayfield.example").id;
  const last = await portal(directAdmin, "/api/people", { action: "remove", orgId: direct.id, userIds: [itId], includeAdmin: true });
  check("the org's last admin can't be removed", last.status === 200 && last.json.removed.length === 0 && /only admin/.test(last.json.skipped[0]?.reason ?? "") && people(direct.id).some((p) => p.id === itId && p.role === "org_admin"), last.text);
  const bulk = await portal(directAdmin, "/api/people", { action: "remove", orgId: direct.id, userIds: dp.filter((p) => p.email !== "it@bayfield.example").map((p) => p.id) });
  check("org admin bulk-removes learners", bulk.status === 200 && bulk.json.removed.length === 2 && people(direct.id).filter((p) => p.role === "learner").length === 1, bulk.text);
} else check("direct customer created", false, JSON.stringify(direct));

/* ------------------------------------------------------------------ ConnectWise: connect */

const wrong = await psa(adminA, pA.id, "connect", { kind: "connectwise", url: CW, ...CREDS.connectwise, privateKey: "WRONGKEY" });
await portal(adminA, `/api/psa?partner=${pA.id}`); // creates the tables
check("wrong credentials: 401 from the PSA, nothing saved", wrong.status === 502 && wrong.json?.psaStatus === 401 && !wrong.text.includes("WRONGKEY") && sql("SELECT COUNT(*) AS n FROM psa_connections")[0].n === 0, wrong.text);
for (const url of ["https://169.254.169.254", "https://10.0.0.5", "http://cw.copperline.example", "https://[::1]", "http://localhost:9931", "http://127.0.0.1.nip.io:9931", "https://user:pw@na.myconnectwise.net"]) {
  const r = await psa(adminA, pA.id, "connect", { kind: "connectwise", url, ...CREDS.connectwise });
  check(`PSA host refused: ${url}`, r.status === 400, `${r.status} ${r.text}`);
}
const conn = await psa(adminA, pA.id, "connect", { kind: "connectwise", url: CW, productIdentifier: "DRC-SAT", ...CREDS.connectwise });
check("ConnectWise connects after a successful test", conn.status === 200 && /company copperline/.test(conn.json?.confirmed ?? ""), conn.text);
const view = await portal(adminA, `/api/psa?partner=${pA.id}`);
check("portal shows connected as … / last4, never the keys", view.status === 200 && view.json.connection.secretLast4 === "TE99" && /company copperline/.test(view.json.connection.account) && !view.text.includes(CREDS.connectwise.privateKey) && !view.text.includes(CREDS.connectwise.publicKey) && !view.text.includes("enc1:"), view.text.slice(0, 400));
const stored = sql("SELECT creds FROM psa_connections")[0].creds;
check("credentials encrypted at rest", stored.startsWith("enc1:") && !stored.includes("CWPRIVATE99") && !stored.includes("CWPUBLIC01"));
check("partner B can't read A's billing sync", (await portal(adminB, `/api/psa?partner=${pA.id}`)).status === 403);
check("partner B can't sync, search or disconnect A's connection", (await psa(adminB, pA.id, "sync")).status === 403 && (await psa(adminB, pA.id, "search", { what: "companies", q: "" })).status === 403 && (await psa(adminB, pA.id, "disconnect")).status === 403);
check("a learner can't touch billing sync", (await psa(await signIn("teller1@pinecrest.example"), pA.id, "preview")).status === 403);

/* ------------------------------------------------------------------ ConnectWise: pickers and mapping */

const comps = await psa(adminA, pA.id, "search", { what: "companies", q: "Kitt" });
check("company picker searches the PSA", comps.json?.options?.length === 1 && comps.json.options[0].name === "Kittredge Freight", comps.text);
const agrs = await psa(adminA, pA.id, "search", { what: "agreements", companyId: "19" });
check("agreement picker lists the company's agreements", agrs.json?.options?.map((o) => o.id).join() === "501", agrs.text);
const lines = await psa(adminA, pA.id, "search", { what: "lines", agreementId: "501" });
check("addition picker shows product IDs and quantities", lines.json?.options?.find((o) => o.id === "9001")?.identifier === "DRC-SAT" && lines.json.options.find((o) => o.id === "9001").quantity === 10, lines.text);
const mapK = await psa(adminA, pA.id, "map", { orgId: kittredge.id, companyId: "19", companyName: "Kittredge Freight", agreementId: "501", agreementName: "Kittredge Managed Services", lineId: "9001", lineName: "DRC-SAT · Security awareness training" });
const mapP = await psa(adminA, pA.id, "map", { orgId: pinecrest.id, companyId: "23", companyName: "Pinecrest Credit Union", agreementId: "502", agreementName: "Pinecrest Managed Services", lineId: "9003", lineName: "DRC-SAT" });
check("clients mapped", mapK.status === 200 && mapP.status === 200, mapK.text + mapP.text);
const sneaky = await psa(adminA, pA.id, "map", { orgId: summitB.id, companyId: "31", agreementId: "503", lineId: "9004" });
check("can't map another partner's client", sneaky.status === 400 && /isn't one of yours/.test(sneaky.json?.error ?? ""), sneaky.text);

/* ------------------------------------------------------------------ ConnectWise: preview and sync */

await mock(CW, "reset");
const prev = await psa(adminA, pA.id, "preview");
const pk = prev.json?.rows?.find((r) => r.orgId === kittredge.id);
check("preview shows old -> new without writing", prev.status === 200 && pk?.from === 10 && pk?.to === 3 && pk.outcome === "would_update" && (await mock(CW, "requests")).every((r) => r.method === "GET"), prev.text);
check("preview writes no log rows", sql("SELECT COUNT(*) AS n FROM psa_sync_log")[0].n === 0);
const sync1 = await psa(adminA, pA.id, "sync");
let st = await mock(CW, "state");
check("sync sets each addition to the active learner count", sync1.status === 200 && st.additions.find((a) => a.id === 9001).quantity === 3 && st.additions.find((a) => a.id === 9003).quantity === 3, sync1.text);
check("other additions on the agreement untouched", st.additions.find((a) => a.id === 9002).quantity === 14);
const patches = (await mock(CW, "requests")).filter((r) => r.method === "PATCH");
check("PATCH bodies are JSON Patch replace quantity", patches.length === 2 && patches.every((p) => p.body[0].op === "replace" && p.body[0].path === "quantity"), JSON.stringify(patches));
const log1 = sql(`SELECT org_id, old_qty, new_qty, outcome, http_status FROM psa_sync_log WHERE trigger = 'manual'`);
check("each client logged old -> new with the PSA status", log1.length === 2 && log1.some((l) => l.org_id === kittredge.id && l.old_qty === 10 && l.new_qty === 3 && l.outcome === "updated" && l.http_status === 200), JSON.stringify(log1));
await mock(CW, "reset");
const sync2 = await psa(adminA, pA.id, "sync");
check("unchanged values are skipped (no writes)", sync2.json?.rows?.every((r) => r.outcome === "unchanged") && (await mock(CW, "requests")).every((r) => r.method === "GET"), sync2.text);

// Removing a learner changes the count on the next sync.
const lee = people(kittredge.id).find((p) => p.email === "lee.hart@kittredge.example");
await portal(adminA, "/api/people", { action: "remove", orgId: kittredge.id, userIds: [lee.id] });
const sync3 = await psa(adminA, pA.id, "sync");
check("count drops after removing a learner", sync3.json?.rows?.find((r) => r.orgId === kittredge.id)?.to === 2 && (await mock(CW, "state")).additions.find((a) => a.id === 9001).quantity === 2, sync3.text);

/* ------------------------------------------------------------------ ConnectWise: error paths */

await invite(adminA, kittredge.id, ["lee.hart@kittredge.example"]);
await mock(CW, "reset");
await mock(CW, "fault", { method: "PATCH", path: "/additions/9001$", status: 429, times: 2, retryAfter: 1 });
const s429 = await psa(adminA, pA.id, "sync");
const patch9001 = (await mock(CW, "requests")).filter((r) => r.method === "PATCH" && r.path.endsWith("/9001"));
check("429 with Retry-After is retried and then succeeds", s429.json?.rows?.find((r) => r.orgId === kittredge.id)?.outcome === "updated" && patch9001.length === 3 && (await mock(CW, "state")).additions.find((a) => a.id === 9001).quantity === 3, s429.text);
await portal(adminA, "/api/people", { action: "remove", orgId: kittredge.id, userIds: [people(kittredge.id).find((p) => p.email === "lee.hart@kittredge.example").id] });
await mock(CW, "fault", { method: "PATCH", path: "/additions/9001$", status: 429, times: 10, retryAfter: 0 });
const s429b = await psa(adminA, pA.id, "sync");
const r429 = s429b.json?.rows?.find((r) => r.orgId === kittredge.id);
check("persistent 429 is logged as an error after 3 tries", r429?.outcome === "error" && r429.httpStatus === 429 && /rate limiting/.test(r429.message ?? ""), s429b.text);
await mock(CW, "reset");
await psa(adminA, pA.id, "map", { orgId: pinecrest.id, companyId: "23", companyName: "Pinecrest Credit Union", agreementId: "502", agreementName: "Pinecrest Managed Services", lineId: "9999", lineName: "deleted addition" });
const s404 = await psa(adminA, pA.id, "sync");
const after404 = await portal(adminA, `/api/psa?partner=${pA.id}`);
check("404 marks the mapping broken; other clients still sync", s404.json?.rows?.find((r) => r.orgId === pinecrest.id)?.httpStatus === 404 && after404.json.clients.find((c) => c.id === pinecrest.id).mapping.brokenAt && s404.json.rows.find((r) => r.orgId === kittredge.id).outcome === "updated", s404.text);
await psa(adminA, pA.id, "map", { orgId: pinecrest.id, companyId: "23", companyName: "Pinecrest Credit Union", agreementId: "502", agreementName: "Pinecrest Managed Services", lineId: "9003", lineName: "DRC-SAT" });
check("re-mapping clears the broken alert", !(await portal(adminA, `/api/psa?partner=${pA.id}`)).json.clients.find((c) => c.id === pinecrest.id).mapping.brokenAt);
await mock(CW, "fault", { method: "GET", path: "/additions/", status: 401, times: 1 });
const s401 = await psa(adminA, pA.id, "sync");
const v401 = await portal(adminA, `/api/psa?partner=${pA.id}`);
check("401 stops the run, the rest are skipped, the connection shows the error", s401.json?.stopped && s401.json.rows.filter((r) => r.outcome === "skipped").length === 1 && /refused the credentials/.test(v401.json.connection.lastError ?? ""), s401.text);
const t401 = await psa(adminA, pA.id, "test");
check("Test connection clears the error once it works", t401.status === 200 && !(await portal(adminA, `/api/psa?partner=${pA.id}`)).json.connection.lastError, t401.text);

/* ------------------------------------------------------------------ ConnectWise: overdue tickets */

const badTickets = await psa(adminA, pA.id, "settings", { tickets: { enabled: true, boardId: null } });
check("tickets need a board", badTickets.status === 400);
const boards = await psa(adminA, pA.id, "search", { what: "boards" });
const prios = await psa(adminA, pA.id, "search", { what: "priorities" });
check("board and priority pickers come from the PSA", boards.json?.options?.length === 2 && prios.json?.options?.length === 2);
// Kittredge is back to three learners (Lee rejoins) for the ticket checks.
await invite(adminA, kittredge.id, ["lee.hart@kittredge.example"]);
await psa(adminA, pA.id, "settings", { tickets: { enabled: true, boardId: "4", boardName: "Account Management", priorityId: "8", priorityName: "Priority 3", closeOnComplete: true } });
// Dana finishes the week; the rest of Kittredge is behind.
const dana = await signIn("dana.ruiz@kittredge.example");
for (const shift of ["monday", "tuesday", "wednesday", "thursday", "friday"]) await finish(dana, `run-dana-${shift}-01`, shift);
check("scheduled tick runs", (await tick()) < 500);
st = await mock(CW, "state");
const tk = st.tickets[0];
check("overdue opens one ticket on the chosen board for the mapped company", st.tickets.length === 1 && tk.company.id === 19 && tk.board.id === 4 && tk.priority.id === 8 && /Kittredge Freight/.test(tk.summary), JSON.stringify(st.tickets));
check("ticket lists who's unfinished and links the client page", /sam\.okafor@kittredge\.example/.test(tk.initialDescription) && !/dana\.ruiz/.test(tk.initialDescription) && tk.initialDescription.includes(`/portal?o=${kittredge.id}`), tk?.initialDescription);
await tick();
check("no duplicate ticket on the next scan", (await mock(CW, "state")).tickets.length === 1);
// Someone else finishes; a day later the scan adds a note instead of a ticket.
const sam = await signIn("sam.okafor@kittredge.example");
for (const shift of ["monday", "tuesday", "wednesday", "thursday", "friday"]) await finish(sam, `run-sam-${shift}-01`, shift);
sql("UPDATE psa_tickets SET created_at = created_at - 90000000");
await tick();
st = await mock(CW, "state");
check("a note, not a duplicate, for the same due date", st.tickets.length === 1 && st.notes.length === 1 && /Still overdue: 2 of 3 finished/.test(st.notes[0].text) && st.notes[0].internalAnalysisFlag === true, JSON.stringify(st.notes));
const daniel = people(kittredge.id).find((p) => p.email === "dana.ruiz@kittredge.example");
check("the ticket is recorded once per client per due date", sql(`SELECT COUNT(*) AS n FROM psa_tickets WHERE org_id = '${kittredge.id}'`)[0].n === 1 && !!daniel);
// The last one finishes: final note and the ticket closes.
const lastOne = await signIn("lee.hart@kittredge.example");
// Lee already has an account, so the re-invite waits for Lee's consent (#86): accept it in the portal.
const leeInvite = (await portal(lastOne, "/api/memberships")).json.orgs.find((o) => o.status === "pending" && o.orgId === kittredge.id);
check("a re-invite waits for the person to accept", !!leeInvite);
check("accepting the invite activates it", (await portal(lastOne, "/api/memberships", { action: "accept", membershipId: leeInvite?.membershipId })).status === 200);
for (const shift of ["monday", "tuesday", "wednesday", "thursday", "friday"]) await finish(lastOne, `run-last-${shift}-01`, shift);
await sleep(2500);
st = await mock(CW, "state");
check("client completes: final note and the ticket closes", st.notes.some((n) => /All 3 people have finished/.test(n.text)) && st.tickets[0].closedFlag === true && sql(`SELECT state FROM psa_tickets WHERE org_id = '${kittredge.id}'`)[0].state === "closed", JSON.stringify(st));

/* ------------------------------------------------------------------ Autotask */

const atConn = await psa(adminC, pC.id, "connect", { kind: "autotask", ...CREDS.autotask, devZoneLookup: AT, productIdentifier: "Security Awareness Training" });
check("Autotask connects via zone discovery", atConn.status === 200 && /drc-sync@copperline\.example/.test(atConn.json?.confirmed ?? ""), atConn.text);
check("Autotask zone lookup sent no credentials", (await mock(AT, "requests")).filter((r) => r.path.includes("zoneInformation")).every((r) => !r.auth));
const atBad = await psa(adminC, pC.id, "connect", { kind: "autotask", ...CREDS.autotask, secret: "nope", devZoneLookup: AT });
check("Autotask wrong secret: 401, the saved connection is untouched", atBad.status === 502 && atBad.json?.psaStatus === 401 && (await portal(adminC, `/api/psa?partner=${pC.id}`)).json.connection.kind === "autotask", atBad.text);
const atComp = await psa(adminC, pC.id, "search", { what: "companies", q: "Kittredge" });
const atAgr = await psa(adminC, pC.id, "search", { what: "agreements", companyId: "1019" });
const atLines = await psa(adminC, pC.id, "search", { what: "lines", agreementId: "601" });
check("Autotask pickers: companies, recurring contracts only, services with units", atComp.json?.options?.[0]?.id === "1019" && atAgr.json?.options?.map((o) => o.id).join() === "601" && atLines.json?.options?.[0]?.name === "Security Awareness Training" && atLines.json.options[0].quantity === 6, atComp.text + atAgr.text + atLines.text);
await psa(adminC, pC.id, "map", { orgId: kittC.id, companyId: "1019", companyName: "Kittredge Freight", agreementId: "601", agreementName: "Kittredge Recurring", lineId: "7001", lineName: "Security Awareness Training" });
const atPrev = await psa(adminC, pC.id, "preview");
check("Autotask preview: 6 -> 3", atPrev.json?.rows?.[0]?.from === 6 && atPrev.json.rows[0].to === 3 && (await mock(AT, "state")).adjustments.length === 0, atPrev.text);
await psa(adminC, pC.id, "sync");
let ast = await mock(AT, "state");
check("Autotask: a ContractServiceAdjustment of -3 effective today", ast.adjustments.length === 1 && ast.adjustments[0].unitChange === -3 && ast.adjustments[0].contractServiceID === 7001 && /T00:00:00Z$/.test(ast.adjustments[0].effectiveDate) && ast.units.find((u) => u.contractServiceID === 7001).units === 3, JSON.stringify(ast));
await psa(adminC, pC.id, "sync");
check("Autotask: unchanged, no second adjustment", (await mock(AT, "state")).adjustments.length === 1);
await psa(adminC, pC.id, "settings", { tickets: { enabled: true, boardId: "29683481", boardName: "Account Management", priorityId: "2", priorityName: "Medium", closeOnComplete: false } });
await tick();
ast = await mock(AT, "state");
const at1 = ast.tickets[0];
check("Autotask overdue ticket: company, queue, priority, status New, due date", ast.tickets.length === 1 && at1.companyID === 1019 && at1.queueID === 29683481 && at1.priority === 2 && at1.status === 1 && !!at1.dueDateTime, JSON.stringify(ast.tickets));
await tick();
check("Autotask: no duplicate", (await mock(AT, "state")).tickets.length === 1);
// Close-on-complete off: the final note only.
for (const e of ["dock1@kittredge-east.example", "dock2@kittredge-east.example", "dock3@kittredge-east.example"]) {
  const c = await signIn(e);
  for (const shift of ["monday", "tuesday", "wednesday", "thursday", "friday"]) await finish(c, `run-${e.slice(0, 5)}-${shift}-01`, shift);
}
await sleep(2500);
ast = await mock(AT, "state");
check("Autotask: completion adds a note (noteType/publish from picklists) and leaves the ticket open", ast.notes.length === 1 && ast.notes[0].ticketID === at1.id && ast.notes[0].publish === 2 && ast.tickets[0].status === 1 && sql(`SELECT state FROM psa_tickets WHERE org_id = '${kittC.id}'`)[0].state === "completed_noted", JSON.stringify(ast));

/* ------------------------------------------------------------------ HaloPSA */

const haloConn = await psa(adminB, pB.id, "connect", { kind: "halo", url: HALO, ...CREDS.halo, productIdentifier: "DRC-SAT" });
check("HaloPSA connects (client credentials, scope all)", haloConn.status === 200, haloConn.text);
const hComp = await psa(adminB, pB.id, "search", { what: "companies", q: "Kitt" });
const hAgr = await psa(adminB, pB.id, "search", { what: "agreements", companyId: "2019" });
const hLines = await psa(adminB, pB.id, "search", { what: "lines", agreementId: "301" });
const hPrio = await psa(adminB, pB.id, "search", { what: "priorities" });
check("Halo pickers: clients, recurring invoices, lines with item codes; priorities de-duplicated", hComp.json?.options?.[0]?.id === "2019" && hAgr.json?.options?.[0]?.id === "301" && hLines.json?.options?.find((l) => l.id === "3011")?.identifier === "DRC-SAT" && hPrio.json?.options?.length === 2, hComp.text + hAgr.text + hLines.text + hPrio.text);
// Summit (B's client) maps to the Kittredge invoice in this mock: the check is only that the right line moves.
await psa(adminB, pB.id, "map", { orgId: summitB.id, companyId: "2019", companyName: "Kittredge Freight", agreementId: "301", agreementName: "Kittredge monthly", lineId: "3011", lineName: "Security awareness training" });
await psa(adminB, pB.id, "sync");
let hst = await mock(HALO, "state");
const inv301 = hst.invoices.find((i) => i.id === 301);
check("Halo: updatelines sets only the mapped line", inv301.lines.find((l) => l.id === 3011).qty_order === 2 && inv301.lines.find((l) => l.id === 3012).qty_order === 9, JSON.stringify(inv301));
const up = (await mock(HALO, "requests")).find((r) => r.path.toLowerCase() === "/api/recurringinvoice/updatelines");
check("Halo: updatelines body names the line and its invoice", JSON.stringify(up?.body) === JSON.stringify([{ id: 3011, ihid: 301, qty_order: 2 }]), JSON.stringify(up));
await psa(adminB, pB.id, "settings", { tickets: { enabled: true, boardId: "4", boardName: "Account Management", priorityId: "3", priorityName: "Medium", closeOnComplete: true } });
await tick();
hst = await mock(HALO, "state");
check("Halo overdue ticket: client, team, priority", hst.tickets.length === 1 && hst.tickets[0].client_id === 2019 && hst.tickets[0].team_id === 4 && hst.tickets[0].priority_id === 3, JSON.stringify(hst.tickets));
for (const e of ["front.desk@summitortho.example", "billing@summitortho.example"]) {
  const c = await signIn(e);
  for (const shift of ["monday", "tuesday", "wednesday", "thursday", "friday"]) await finish(c, `run-${e.slice(0, 5)}-${shift}-01`, shift);
}
await sleep(2500);
hst = await mock(HALO, "state");
check("Halo: completion adds a private note and closes (status 9)", hst.actions.length === 1 && hst.actions[0].hiddenfromuser === true && hst.tickets[0].status_id === 9, JSON.stringify(hst));

/* ------------------------------------------------------------------ nightly, audit, secrets, disconnect */

// Each partner already had tonight's run on the first tick after it connected (PSA_SYNC_HOUR_UTC=0). Start a new "day".
const since = Date.now();
sql("UPDATE psa_connections SET last_sync_day = NULL");
await mock(CW, "reset");
await tick();
const nightly = sql(`SELECT partner_id, COUNT(DISTINCT run_id) AS runs FROM psa_sync_log WHERE trigger = 'nightly' AND at >= ${since} GROUP BY partner_id`);
check("nightly sync runs once per partner from the cron", nightly.length === 3 && nightly.every((r) => r.runs === 1), JSON.stringify(nightly));
await tick();
check("…and not twice the same day", sql(`SELECT COUNT(DISTINCT run_id) AS n FROM psa_sync_log WHERE trigger = 'nightly' AND at >= ${since}`)[0].n === 3);
const acts = sql("SELECT DISTINCT action FROM audit_log WHERE area = 'psa'").map((r) => r.action);
check("audit: connect, mapping, settings, preview, manual sync, test", ["psa.connect", "psa.mapping.set", "psa.settings", "psa.preview", "psa.sync", "psa.test"].every((a) => acts.includes(a)), acts.join(","));
const everything = JSON.stringify([sql("SELECT * FROM audit_log"), sql("SELECT * FROM psa_sync_log"), sql("SELECT * FROM psa_tickets"), sql("SELECT account, creds_last4, base_url FROM psa_connections")]);
check("no credential appears in logs, audit or views", ["CWPRIVATE99", "CWPUBLIC01", "ATSECRET77", "ATCODE55", "HALOSECRET33"].every((s) => !everything.includes(s)));
const disc = await psa(adminA, pA.id, "disconnect");
check("disconnect forgets credentials and mappings, keeps the log", disc.status === 200 && sql(`SELECT COUNT(*) AS n FROM psa_connections WHERE partner_id = '${pA.id}'`)[0].n === 0 && sql(`SELECT COUNT(*) AS n FROM psa_mappings WHERE partner_id = '${pA.id}'`)[0].n === 0 && sql(`SELECT COUNT(*) AS n FROM psa_sync_log WHERE partner_id = '${pA.id}'`)[0].n > 0);
check("disconnect is audit-logged", sql("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'psa.disconnect'")[0].n === 1);

if (process.env.KEEP) {
  // Leave the worker and mocks up (for screenshots), reconnect A so its page has data.
  await psa(adminA, pA.id, "connect", { kind: "connectwise", url: CW, productIdentifier: "DRC-SAT", ...CREDS.connectwise });
  await psa(adminA, pA.id, "map", { orgId: kittredge.id, companyId: "19", companyName: "Kittredge Freight", agreementId: "501", agreementName: "Kittredge Managed Services", lineId: "9001", lineName: "DRC-SAT · Security awareness training" });
  await psa(adminA, pA.id, "map", { orgId: pinecrest.id, companyId: "23", companyName: "Pinecrest Credit Union", agreementId: "502", agreementName: "Pinecrest Managed Services", lineId: "9999", lineName: "DRC-SAT (deleted)" });
  await psa(adminA, pA.id, "sync");
  console.log(`\n${failures ? `${failures} FAILED` : "all passed"}; KEEP: worker on ${BASE}, partner ${pA.id}, kittredge ${kittredge.id}`);
  process.exitCode = failures ? 1 : 0;
} else {
  await stopWorker();
  for (const m of mocks) m.close();
  console.log(`\n${failures ? `${failures} FAILED` : "all passed"}`);
  process.exit(failures ? 1 : 0);
}
