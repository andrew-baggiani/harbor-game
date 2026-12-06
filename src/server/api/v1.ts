// The public REST API, v1. Server-to-server only: `Authorization: Bearer drc_live_...`, never cookies, never a key in
// the URL, no CORS. Every response carries X-Request-Id; errors share one shape:
//   { "error": { "type": "...", "message": "...", "request_id": "req_..." } }
// Documented at /developers.
import { getDb, getEnv, type D1Database, type Env } from "@/server/env";
import { newId } from "@/server/crypto";
import { Forbidden, exportEvents } from "@/server/db";
import { decisionLogCsv, evidencePack } from "@/server/evidence";
import { playbookTimeline } from "@/server/playbook";
import { packageDef } from "@/content/week/packages";
import { programMinutes } from "@/content/week/program";
import { orgProgram } from "@/server/program";
import { authenticateKey, hiderFor, rateLimit, type AuthedKey } from "@/server/api/store";
import { hideRows } from "@/server/api/pseudonym";
import { bearerToken, decodeCursor, encodeCursor, hasScope, keyInQuery, maskKey, page, parseLimit, type Scope } from "@/server/api/core";
import { clientSummaries, iso, keyAccess, ownedOrg, ownedOrgIds, peopleOf, progressOf, totalLearners, usageOf } from "@/server/api/data";
import { API_VERSION, listEndpoints, recentDeliveries } from "@/server/api/webhooks";
import { lazyTick } from "@/server/api/events";
import { ipKey, peek, take } from "@/server/ratelimit";

type ErrorType = "invalid_request" | "authentication_required" | "invalid_api_key" | "insufficient_scope" | "not_found" | "method_not_allowed" | "rate_limited" | "server_error" | "unavailable";

class ApiError extends Error {
  constructor(
    public status: number,
    public type: ErrorType,
    message: string,
  ) {
    super(message);
  }
}

type Ctx = { db: D1Database; env: Env; key: AuthedKey; url: URL; requestId: string };

function respond(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-api-version": API_VERSION, ...headers },
  });
}

function errorBody(e: ApiError, requestId: string) {
  return { error: { type: e.type, message: e.message, request_id: requestId } };
}

function need(key: AuthedKey, scope: Scope) {
  if (!hasScope(key.scopes, scope)) throw new ApiError(403, "insufficient_scope", `This key doesn't have the "${scope}" scope.`);
}

function paging(url: URL) {
  const limit = parseLimit(url.searchParams.get("limit"));
  if (limit === null) throw new ApiError(400, "invalid_request", "limit must be a whole number from 1 to 100.");
  const after = decodeCursor(url.searchParams.get("cursor"));
  if (after === false) throw new ApiError(400, "invalid_request", "That cursor isn't valid. Use next_cursor from the previous page.");
  return { limit, after };
}

const list = (data: unknown[], hasMore: boolean, nextCursor: string | null, extra: Record<string, unknown> = {}) => ({ object: "list", data, has_more: hasMore, next_cursor: nextCursor, ...extra });

async function client(ctx: Ctx, id: string) {
  const org = await ownedOrg(ctx.db, ctx.key.owner, id);
  // Someone else's client and a client that doesn't exist look the same.
  if (!org) throw new ApiError(404, "not_found", "No client with that id.");
  return org;
}

/* ------------------------------------------------------------------ routes */

async function me(ctx: Ctx) {
  const { db, key } = ctx;
  const owner =
    key.owner.kind === "partner"
      ? await db.prepare("SELECT id, name FROM partners WHERE id = ?").bind(key.owner.id).first<{ id: string; name: string }>()
      : await db.prepare("SELECT id, name FROM orgs WHERE id = ?").bind(key.owner.id).first<{ id: string; name: string }>();
  return {
    object: "api_key",
    id: key.id,
    name: key.name,
    key: maskKey(key.last4),
    scopes: key.scopes,
    hide_names: key.hideNames,
    created_at: iso(key.createdAt),
    owner: { type: key.owner.kind === "partner" ? "partner" : "organization", id: key.owner.id, name: owner?.name ?? null },
    api_version: API_VERSION,
  };
}

async function clients(ctx: Ctx) {
  const { limit, after } = paging(ctx.url);
  const ids = await ownedOrgIds(ctx.db, ctx.key.owner, after, limit);
  const more = ids.length > limit;
  const data = await clientSummaries(ctx.db, ids.slice(0, limit));
  return list(data, more, more && data.length ? encodeCursor(data[data.length - 1].id) : null);
}

async function people(ctx: Ctx, id: string) {
  await client(ctx, id);
  const { limit, after } = paging(ctx.url);
  const status = ctx.url.searchParams.get("status");
  if (status && !["complete", "in_progress", "not_started"].includes(status)) throw new ApiError(400, "invalid_request", "status must be complete, in_progress or not_started.");
  const people = await hideRows(hiderFor(ctx.key), (await peopleOf(ctx.db, keyAccess(ctx.key.owner, ctx.key.id), id)).people);
  const p = page(status ? people.filter((x) => x.status === status) : people, after, limit);
  return list(p.data, p.hasMore, p.nextCursor, { client_id: id });
}

async function progress(ctx: Ctx, id: string) {
  const org = await client(ctx, id);
  const { people, program } = await peopleOf(ctx.db, keyAccess(ctx.key.owner, ctx.key.id), id);
  return {
    client_id: org.id,
    ...progressOf(people, program),
    pace: program.pace,
    package: { id: program.package, name: packageDef(program.package).name, minutes_per_person_per_year: { game: programMinutes(program), course: programMinutes(program, "course") } },
    phishing_and_email_fraud: "covered" as const,
    as_of: new Date().toISOString(),
  };
}

type Pack = Awaited<ReturnType<typeof evidencePack>>;

/** The client's training package (src/content/week/packages.ts): how long it asks of each person a year. */
function packageJson(pack: Pack) {
  return {
    id: pack.program.package,
    name: pack.program.name,
    minutes_per_person_per_year: pack.program.minutesPerPerson,
    required_shifts: pack.program.shifts,
    add_ons: { new_hire_shift: pack.program.extras.newHire, two_minute_drills: pack.program.extras.drills },
  };
}

/** "Phishing and email fraud: covered", with the decisions behind it and the controls they map to. */
function phishingJson(pack: Pack) {
  return {
    status: "covered" as const,
    statement: pack.phishing.line,
    decisions: pack.phishing.items,
    controls: pack.phishing.controls,
  };
}

/** "Staff practiced <Company>'s own reporting procedure", with the playbook as it stood on the training date. */
function ownProcedureJson(pack: Pack) {
  return {
    statement: pack.playbook.statement || null,
    as_of: iso(pack.playbook.asOf),
    company_name: pack.playbook.companyName,
    decisions_practiced: pack.playbook.practiced,
    covers: pack.playbook.topics,
    summary: pack.playbook.rows,
    changed_since: pack.playbook.changedSince,
  };
}

async function evidence(ctx: Ctx, id: string) {
  const org = await client(ctx, id);
  const pack = await evidencePack(ctx.db, keyAccess(ctx.key.owner, ctx.key.id), id);
  const base = `/api/v1/clients/${org.id}/evidence`;
  return {
    object: "evidence",
    client_id: org.id,
    generated_at: iso(pack.generatedAt),
    period: { from: iso(pack.period.from), to: iso(pack.period.to) },
    totals: {
      people: pack.totals.people,
      trained: pack.totals.trained,
      decisions: pack.totals.decisions,
      correct: pack.totals.correct,
      shifts_completed: pack.totals.shiftsCompleted,
      minutes_completed: pack.totals.minutesCompleted,
      drills: pack.totals.drills,
    },
    package: packageJson(pack),
    phishing_and_email_fraud: phishingJson(pack),
    frameworks: [...new Set(pack.controls.map((c) => c.framework))],
    own_procedure: ownProcedureJson(pack),
    evidence_pack: { format: "json", url: `${base}/pack`, portal_url: `${ctx.url.origin}/evidence?org=${org.id}`, note: "The portal page needs a signed-in admin; print it to PDF from there." },
    decision_log: { format: "csv", url: `${base}/decisions.csv`, rows: pack.totals.decisions + pack.totals.shiftsCompleted },
  };
}

async function evidenceJson(ctx: Ctx, id: string) {
  await client(ctx, id);
  const pack = await evidencePack(ctx.db, keyAccess(ctx.key.owner, ctx.key.id), id);
  return {
    object: "evidence_pack",
    client: pack.org,
    partner: { name: pack.partner.name },
    generated_at: iso(pack.generatedAt),
    period: { from: iso(pack.period.from), to: iso(pack.period.to) },
    totals: pack.totals,
    package: packageJson(pack),
    phishing_and_email_fraud: phishingJson(pack),
    people: (await hideRows(hiderFor(ctx.key), pack.people)).map((p) => ({ ...p, last_activity_at: iso(p.lastActive), lastActive: undefined, shift_decisions: p.shiftDecisions, shiftDecisions: undefined })),
    scenarios: pack.scenarios,
    controls: pack.controls,
    own_procedure: ownProcedureJson(pack),
  };
}

async function decisionsCsv(ctx: Ctx, id: string): Promise<{ csv: string; filename: string }> {
  await client(ctx, id);
  const rows = await hideRows(hiderFor(ctx.key), await exportEvents(ctx.db, keyAccess(ctx.key.owner, ctx.key.id), id));
  return { csv: decisionLogCsv(rows, (await orgProgram(ctx.db, id)).package, await playbookTimeline(ctx.db, id)), filename: `dryrun-decisions-${id}.csv` };
}

async function usage(ctx: Ctx) {
  const { limit, after } = paging(ctx.url);
  const ids = await ownedOrgIds(ctx.db, ctx.key.owner, after, limit);
  const more = ids.length > limit;
  const data = await usageOf(ctx.db, ids.slice(0, limit));
  const totals = await totalLearners(ctx.db, ctx.key.owner);
  const asOf = new Date();
  return list(data, more, more && data.length ? encodeCursor(data[data.length - 1].id) : null, {
    as_of: asOf.toISOString(),
    as_of_date: asOf.toISOString().slice(0, 10),
    totals,
    counting: "active_learners is everyone enrolled as a learner right now (what seats are measured by). started_learners have recorded at least one decision.",
  });
}

async function webhooks(ctx: Ctx) {
  const eps = await listEndpoints(ctx.db, ctx.key.owner);
  const recent = await recentDeliveries(ctx.db, ctx.key.owner, 100);
  return list(
    eps.map((e) => {
      const last = recent.find((d) => d.endpointId === e.id);
      return {
        id: e.id,
        object: "webhook_endpoint",
        url: e.url,
        events: e.events,
        active: e.active,
        secret: `whsec_…${e.secretLast4}`,
        created_at: iso(e.createdAt),
        last_delivery: last ? { id: last.id, type: last.type, status: last.status, http_status: last.lastStatus, at: iso(last.deliveredAt ?? last.createdAt) } : null,
        consecutive_failures: e.failures,
      };
    }),
    false,
    null,
  );
}

/* ------------------------------------------------------------------ dispatch */

const ID = "([A-Za-z0-9_]{1,80})";
const ROUTES: [string, RegExp, (ctx: Ctx, ...m: string[]) => Promise<unknown>][] = [
  ["GET", /^\/me$/, me],
  ["GET", /^\/clients$/, clients],
  ["GET", new RegExp(`^/clients/${ID}$`), async (ctx, id) => (await clientSummaries(ctx.db, [(await client(ctx, id)).id]))[0]],
  ["GET", new RegExp(`^/clients/${ID}/people$`), people],
  ["GET", new RegExp(`^/clients/${ID}/progress$`), progress],
  ["GET", new RegExp(`^/clients/${ID}/evidence$`), evidence],
  ["GET", new RegExp(`^/clients/${ID}/evidence/pack$`), evidenceJson],
  ["GET", /^\/usage$/, usage],
  ["GET", /^\/webhooks$/, webhooks],
];
const CSV_ROUTE = new RegExp(`^/clients/${ID}/evidence/decisions\\.csv$`);

export async function handleV1(request: Request): Promise<Response> {
  const requestId = newId("req_");
  const base: Record<string, string> = { "x-request-id": requestId };
  const fail = (e: ApiError, extra: Record<string, string> = {}) => respond(errorBody(e, requestId), e.status, { ...base, ...extra });
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/v1/, "").replace(/\/+$/, "") || "/";
    // Keys in URLs end up in logs and browser history: refuse, and don't even look the key up.
    if (keyInQuery(url)) return fail(new ApiError(400, "invalid_request", "Send the API key in the Authorization header (Bearer), never in the URL. If a real key was in this URL, revoke it."));
    if (request.method === "OPTIONS") return fail(new ApiError(405, "method_not_allowed", "This API is for servers; it doesn't support browser cross-origin requests."));
    const env = await getEnv();
    const db = await getDb();
    if (!db) return fail(new ApiError(503, "unavailable", "The API database isn't connected here."));
    const token = bearerToken(request.headers.get("authorization"));
    if (!token)
      return fail(new ApiError(401, "authentication_required", "Send your API key as Authorization: Bearer drc_live_..."), { "www-authenticate": 'Bearer realm="Dry Run Cyber API"' });
    // Failed key checks are limited per network, so nobody can hammer the key lookup (keys themselves are unguessable).
    const badKeys = { key: `v1:badkey:${await ipKey(request)}`, limit: 60, seconds: 600 };
    if ((await peek(db, badKeys)) >= badKeys.limit) return fail(new ApiError(429, "rate_limited", "Too many requests with invalid API keys from here. Try again in a few minutes."), { "retry-after": "600" });
    const key = await authenticateKey(db, token);
    if (!key) await take(db, [badKeys]);
    if (!key) return fail(new ApiError(401, "invalid_api_key", "That API key isn't valid or has been revoked."), { "www-authenticate": 'Bearer realm="Dry Run Cyber API", error="invalid_token"' });
    const rl = await rateLimit(db, key.id);
    const rate = { "x-ratelimit-limit": String(rl.limit), "x-ratelimit-remaining": String(rl.remaining), "x-ratelimit-reset": String(rl.resetAt) };
    Object.assign(base, rate);
    if (!rl.allowed)
      return fail(new ApiError(429, "rate_limited", `Rate limit is ${rl.limit} requests a minute per key. Try again after the reset.`), {
        "retry-after": String(Math.max(1, rl.resetAt - Math.floor(Date.now() / 1000))),
      });
    // Retries and the overdue scan also run off API traffic, so they happen even without the cron.
    await lazyTick(db, env);

    const ctx: Ctx = { db, env, key, url, requestId };
    const csv = CSV_ROUTE.exec(path);
    if (csv) {
      if (request.method !== "GET") return fail(new ApiError(405, "method_not_allowed", "Use GET."), { allow: "GET" });
      need(key, "read");
      const out = await decisionsCsv(ctx, csv[1]);
      return new Response(out.csv, {
        headers: { ...base, "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${out.filename}"`, "cache-control": "no-store", "x-api-version": API_VERSION },
      });
    }
    if (/^\/webhooks(\/[A-Za-z0-9_]+)?$/.test(path) && request.method !== "GET") {
      need(key, "webhooks:write");
      return fail(new ApiError(405, "method_not_allowed", "Webhook endpoints are managed in the portal for now."));
    }
    for (const [method, re, fn] of ROUTES) {
      const m = re.exec(path);
      if (!m) continue;
      if (request.method !== method) return fail(new ApiError(405, "method_not_allowed", `Use ${method}. Keys are read-only for now.`), { allow: method });
      need(key, "read");
      return respond(await fn(ctx, ...m.slice(1)), 200, base);
    }
    return fail(new ApiError(404, "not_found", `No such endpoint: ${request.method} /api/v1${path}. See https://dryruncyber.com/developers.`));
  } catch (err) {
    if (err instanceof ApiError) return fail(err);
    if (err instanceof Forbidden) return fail(new ApiError(404, "not_found", "No client with that id."));
    console.error("[api/v1]", requestId, err instanceof Error ? err.message : "error");
    return fail(new ApiError(500, "server_error", "Something went wrong on our side. Quote the request id if you contact us."));
  }
}
