// PSA billing sync: the parts with no database, network or runtime bindings, so they can be unit tested with plain
// Node (src/server/psa/core.test.ts). Request builders for each PSA, quantity planning, ticket text, retry timing.
//
// Vendor documentation these builders follow (checked December 2026; links also in the PR):
//
// ConnectWise PSA (Manage) REST API, v3.0 (https://developer.connectwise.com/Products/ConnectWise_PSA — the reference
// needs a free developer login; the shapes below are also what the vendor-maintained SDKs generated from that
// reference send):
//   - Auth: `Authorization: Basic base64("<companyId>+<publicKey>:<privateKey>")` plus a `clientId` header (a
//     clientId is issued per integration at https://developer.connectwise.com/ClientID).
//   - Base: https://<site>/v4_6_release/apis/3.0 (cloud sites use the api- host, e.g. api-na.myconnectwise.net).
//   - GET  /company/companies?conditions=name like "%x%"            (companies)
//   - GET  /finance/agreements?conditions=company/id=N               (agreements)
//   - GET  /finance/agreements/{id}/additions                        (agreement additions, `quantity` field)
//   - PATCH /finance/agreements/{id}/additions/{additionId}          body: JSON Patch [{op, path, value}]
//     (agreement additions API: https://www.rubydoc.info/gems/connectwise-ruby-sdk/ConnectWise/AgreementAdditionsApi)
//   - POST /service/tickets, POST /service/tickets/{id}/notes, PATCH /service/tickets/{id} (status),
//     GET /service/boards, GET /service/priorities, GET /service/boards/{id}/statuses
//
// Autotask (Datto/Kaseya) REST API (https://autotask.net/help/developerhelp/Content/APIs/REST/REST_API_Home.htm):
//   - Zone discovery, no auth: GET https://webservices.autotask.net/atservicesrest/v1.0/zoneInformation?user=<api user>
//     returns { zoneName, url, webUrl, ci }; `url` is the base for every later call
//     (https://autotask.net/help/developerhelp/content/APIs/REST/API_Calls/REST_ZoneInformation.htm).
//   - Auth headers: ApiIntegrationCode, UserName, Secret
//     (https://autotask.net/help/developerhelp/content/apis/rest/General_Topics/REST_Security_Auth.htm).
//   - Queries: POST /v1.0/<Entity>/query with {"filter":[{"op","field","value"}]}; response {items, pageDetails}
//     (https://autotask.net/help/DeveloperHelp/Content/APIs/REST/API_Calls/REST_Basic_Query_Calls.htm).
//   - ContractServices has no writable units field; units are read from ContractServiceUnits (query only) and changed
//     by creating a ContractServiceAdjustments row {contractID, contractServiceID, effectiveDate, unitChange}
//     (https://autotask.net/help/DeveloperHelp/Content/APIs/REST/Entities/ContractServicesEntity.htm,
//      https://autotask.net/help/developerhelp/content/APIs/REST/Entities/ContractServiceUnitsEntity.htm,
//      https://autotask.net/help/developerhelp/content/APIs/REST/Entities/ContractServiceAdjustmentsEntity.htm).
//   - Tickets: POST /v1.0/Tickets (companyID, title, status, priority, queueID, dueDateTime); notes: POST
//     /v1.0/Tickets/{id}/Notes (ticketID, title, description, noteType, publish); picklists from
//     GET /v1.0/<Entity>/entityInformation/fields
//     (https://autotask.net/help/DeveloperHelp/Content/APIs/REST/Entities/TicketsEntity.htm,
//      https://autotask.net/help/DeveloperHelp/Content/APIs/REST/Entities/TicketNotesEntity.htm,
//      https://autotask.net/help/developerhelp/Content/APIs/REST/API_Calls/REST_EntityInformationCall.htm).
//
// HaloPSA API (https://halopsa.com/guides/article?kbid=1499; each tenant also serves its own reference at /apidoc):
//   - Auth: POST <tenant>/auth/token, grant_type=client_credentials, client_id, client_secret, scope=all; then
//     `Authorization: Bearer <access_token>` on <tenant>/api/...
//   - GET /api/Client?search=, GET /api/RecurringInvoice?client_id=&includelines=true, GET /api/RecurringInvoice/{id}
//   - Quantity: POST /api/RecurringInvoice/updatelines [{id: <line id>, ihid: <invoice id>, qty_order: n}] — updates
//     only the named line, so other lines and pro-rata entries are left alone. We use recurring invoice lines (not
//     contract quantities) because that is what Halo bills per-seat products from.
//   - Tickets: POST /api/Tickets [{...}] (create, or update with id), notes: POST /api/Actions [{ticket_id, note}].

export const PSA_KINDS = ["connectwise", "autotask", "halo"] as const;
export type PsaKind = (typeof PSA_KINDS)[number];
export const PSA_LABEL: Record<PsaKind, string> = { connectwise: "ConnectWise PSA", autotask: "Autotask", halo: "HaloPSA" };
/** What each PSA calls the thing we map to, and the line we update. */
export const PSA_TERMS: Record<PsaKind, { agreement: string; line: string; board: string }> = {
  connectwise: { agreement: "Agreement", line: "Agreement addition", board: "Service board" },
  autotask: { agreement: "Recurring service contract", line: "Contract service", board: "Queue" },
  halo: { agreement: "Recurring invoice", line: "Invoice line", board: "Team" },
};

export const isPsaKind = (v: unknown): v is PsaKind => typeof v === "string" && (PSA_KINDS as readonly string[]).includes(v);

/* ------------------------------------------------------------------ credentials */

export type CwCreds = { companyId: string; publicKey: string; privateKey: string; clientId: string };
export type AtCreds = { username: string; secret: string; integrationCode: string };
export type HaloCreds = { clientId: string; clientSecret: string };
export type PsaCreds = CwCreds | AtCreds | HaloCreds;

const clean = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Pulls exactly the fields a PSA needs out of a form body; null (with the missing field) if one is empty. */
export function readCreds(kind: PsaKind, b: Record<string, unknown>): { ok: true; creds: PsaCreds } | { ok: false; reason: string } {
  if (kind === "connectwise") {
    const c = { companyId: clean(b.companyId, 80), publicKey: clean(b.publicKey), privateKey: clean(b.privateKey), clientId: clean(b.clientId) };
    if (!c.companyId) return { ok: false, reason: "Enter your ConnectWise company ID (the one you sign in with)." };
    if (!c.publicKey || !c.privateKey) return { ok: false, reason: "Enter the API member's public and private keys." };
    if (!c.clientId) return { ok: false, reason: "Enter a ConnectWise clientId (free at developer.connectwise.com/ClientID)." };
    if (/[+:]/.test(c.companyId) || c.publicKey.includes(":")) return { ok: false, reason: "The company ID and public key can't contain '+' or ':'." };
    return { ok: true, creds: c };
  }
  if (kind === "autotask") {
    const c = { username: clean(b.username), secret: clean(b.secret), integrationCode: clean(b.integrationCode) };
    if (!c.username || !c.username.includes("@")) return { ok: false, reason: "Enter the API user's username (an email address)." };
    if (!c.secret) return { ok: false, reason: "Enter the API user's secret." };
    if (!c.integrationCode) return { ok: false, reason: "Enter the API tracking identifier (integration code)." };
    return { ok: true, creds: c };
  }
  const c = { clientId: clean(b.clientId), clientSecret: clean(b.clientSecret, 400) };
  if (!c.clientId || !c.clientSecret) return { ok: false, reason: "Enter the Halo application's client ID and client secret." };
  return { ok: true, creds: c };
}

/** The non-secret "connected as …" line and the last four characters of the main secret. Never the secret itself. */
export function credsDisplay(kind: PsaKind, c: PsaCreds): { account: string; last4: string } {
  const last4 = (s: string) => s.slice(-4);
  if (kind === "connectwise") {
    const x = c as CwCreds;
    return { account: `company ${x.companyId}, API member key …${last4(x.publicKey)}`, last4: last4(x.privateKey) };
  }
  if (kind === "autotask") {
    const x = c as AtCreds;
    return { account: x.username, last4: last4(x.secret) };
  }
  const x = c as HaloCreds;
  return { account: `application …${last4(x.clientId)}`, last4: last4(x.clientSecret) };
}

/* ------------------------------------------------------------------ hosts */

/**
 * ConnectWise: people type their login site ("na.myconnectwise.net"), the API host ("api-na.myconnectwise.net") or
 * an on-premise host. Cloud login sites map to their api- host. Returns an https origin string (not yet checked for
 * being public; the caller runs the SSRF guard on it).
 */
export function normalizeCwSite(input: string): string | null {
  let s = (input ?? "").trim();
  if (!s) return null;
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}`;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.username || u.password) return null;
  let host = u.hostname.toLowerCase();
  if (/^(na|eu|au|aus|za|staging)\.myconnectwise\.net$/.test(host)) host = `api-${host}`;
  return `${u.protocol}//${host}${u.port ? `:${u.port}` : ""}`;
}

/** HaloPSA: the tenant's own URL ("copperline.halopsa.com" or a custom domain). Returns an origin string. */
export function normalizeHaloTenant(input: string): string | null {
  let s = (input ?? "").trim();
  if (!s) return null;
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if (u.username || u.password) return null;
    return `${u.protocol}//${u.hostname.toLowerCase()}${u.port ? `:${u.port}` : ""}`;
  } catch {
    return null;
  }
}

export const AUTOTASK_ZONE_LOOKUP = "https://webservices.autotask.net/atservicesrest/v1.0/zoneInformation";

/** The zone URL Autotask hands back must itself be an Autotask https host; anything else is refused. */
export function autotaskZoneOk(url: unknown): string | null {
  if (typeof url !== "string") return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return null;
    const host = u.hostname.toLowerCase();
    if (!/^[a-z0-9-]+\.autotask\.net$/.test(host)) return null;
    // Keep the path up to atservicesrest/ (the docs' `url` is ".../atservicesrest/").
    const path = u.pathname.replace(/\/?$/, "/");
    return `https://${host}${/\/atservicesrest\/$/i.test(path) ? path : "/atservicesrest/"}`;
  } catch {
    return null;
  }
}

/** Local development only: the literal loopback spelling, nothing else (same rule as DRC_DEV_LOCAL_WEBHOOKS). */
export function isLoopbackDevUrl(url: string): boolean {
  return /^http:\/\/127\.0\.0\.1:\d{2,5}(\/[A-Za-z0-9/_.-]*)?$/.test((url ?? "").trim());
}

/* ------------------------------------------------------------------ request builders */

export const CW_API_PATH = "/v4_6_release/apis/3.0";

export function cwAuthHeader(c: Pick<CwCreds, "companyId" | "publicKey" | "privateKey">): string {
  const raw = `${c.companyId}+${c.publicKey}:${c.privateKey}`;
  const bytes = new TextEncoder().encode(raw);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return `Basic ${btoa(s)}`;
}

export function cwHeaders(c: CwCreds): Record<string, string> {
  return { authorization: cwAuthHeader(c), clientid: c.clientId, accept: "application/json", "content-type": "application/json" };
}

/** A string literal inside a ConnectWise `conditions` expression. */
export function cwString(v: string): string {
  return `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function cwCompanySearch(q: string): string {
  const term = q.trim().slice(0, 60).replace(/[%_]/g, "");
  const cond = term ? `name like ${cwString(`%${term}%`)} and deletedFlag = false` : "deletedFlag = false";
  return `/company/companies?conditions=${encodeURIComponent(cond)}&orderBy=${encodeURIComponent("name asc")}&pageSize=50&fields=id,identifier,name`;
}

export function cwAgreementsPath(companyId: number): string {
  return `/finance/agreements?conditions=${encodeURIComponent(`company/id = ${companyId} and cancelledFlag = false`)}&pageSize=100&fields=id,name,type`;
}

export function cwAdditionsPath(agreementId: number): string {
  return `/finance/agreements/${agreementId}/additions?pageSize=200&fields=id,product,description,quantity,cancelledDate`;
}

export function cwQuantityPatch(quantity: number): { op: "replace"; path: "quantity"; value: number }[] {
  return [{ op: "replace", path: "quantity", value: safeQuantity(quantity) }];
}

export function cwTicketBody(t: TicketInput): Record<string, unknown> {
  return {
    summary: t.summary.slice(0, 100),
    company: { id: Number(t.companyId) },
    board: { id: Number(t.boardId) },
    ...(t.priorityId ? { priority: { id: Number(t.priorityId) } } : {}),
    initialDescription: t.details,
  };
}

/** Internal note (not emailed to the client's contact). */
export function cwNoteBody(text: string): Record<string, unknown> {
  return { text, internalAnalysisFlag: true, detailDescriptionFlag: false, resolutionFlag: false };
}

export function cwStatusPatch(statusId: number) {
  return [{ op: "replace", path: "status", value: { id: statusId } }];
}

export function atHeaders(c: AtCreds): Record<string, string> {
  return { ApiIntegrationCode: c.integrationCode, UserName: c.username, Secret: c.secret, accept: "application/json", "content-type": "application/json" };
}

export type AtFilter = { op: string; field?: string; value?: unknown; items?: AtFilter[] };
export function atQuery(filter: AtFilter[], includeFields?: string[]): Record<string, unknown> {
  return { ...(includeFields ? { IncludeFields: includeFields } : {}), filter };
}

/** Autotask dates are UTC ISO strings; adjustments take effect from the start of today (UTC). */
export function atDay(now: number): string {
  return `${new Date(now).toISOString().slice(0, 10)}T00:00:00Z`;
}

export function atAdjustmentBody(a: { contractId: number; contractServiceId: number; current: number; target: number; now: number }) {
  return {
    contractID: a.contractId,
    contractServiceID: a.contractServiceId,
    effectiveDate: atDay(a.now),
    unitChange: safeQuantity(a.target) - Math.max(0, Math.floor(a.current)),
  };
}

export function atTicketBody(t: TicketInput & { statusNew: number; now: number }): Record<string, unknown> {
  return {
    companyID: Number(t.companyId),
    title: t.summary.slice(0, 255),
    description: t.details.slice(0, 8000),
    status: t.statusNew,
    ...(t.priorityId ? { priority: Number(t.priorityId) } : {}),
    ...(t.boardId ? { queueID: Number(t.boardId) } : {}),
    // Required unless the ticket category sets a default due date and time.
    dueDateTime: new Date(t.now + 2 * 86_400_000).toISOString(),
  };
}

export function atNoteBody(ticketId: number, text: string, picks: { noteType: number; publish: number }) {
  return { ticketID: ticketId, title: "Dry Run Cyber update", description: text.slice(0, 32000), noteType: picks.noteType, publish: picks.publish };
}

export type Picklist = { value: string; label: string; isDefaultValue?: boolean; isActive?: boolean };

/** A picklist value: by label first, else the default, else the fallback. */
export function pickValue(list: Picklist[] | null | undefined, opts: { label?: RegExp; fallback: number }): number {
  const live = (list ?? []).filter((p) => p.isActive !== false);
  const byLabel = opts.label ? live.find((p) => opts.label!.test(p.label)) : undefined;
  const chosen = byLabel ?? live.find((p) => p.isDefaultValue) ?? null;
  const n = chosen ? Number(chosen.value) : NaN;
  return Number.isFinite(n) ? n : opts.fallback;
}

export function haloTokenForm(c: HaloCreds): string {
  return new URLSearchParams({ grant_type: "client_credentials", client_id: c.clientId, client_secret: c.clientSecret, scope: "all" }).toString();
}

export function haloLineUpdate(invoiceId: number, lineId: number, quantity: number) {
  return [{ id: lineId, ihid: invoiceId, qty_order: safeQuantity(quantity) }];
}

export function haloTicketBody(t: TicketInput): Record<string, unknown>[] {
  return [
    {
      summary: t.summary.slice(0, 250),
      details: t.details,
      client_id: Number(t.companyId),
      ...(t.boardId ? { team_id: Number(t.boardId) } : {}),
      ...(t.priorityId ? { priority_id: Number(t.priorityId) } : {}),
    },
  ];
}

export function haloNoteBody(ticketId: number, text: string) {
  return [{ ticket_id: ticketId, note: text, outcome: "Private Note", hiddenfromuser: true }];
}

/** Halo's built-in Closed status is 9. */
export const HALO_CLOSED_STATUS = 9;
export function haloCloseBody(ticketId: number) {
  return [{ id: ticketId, status_id: HALO_CLOSED_STATUS }];
}

/** Pulls an array out of Halo's list responses, which come bare or wrapped ({ clients: [...] }, { invoices: [...] }). */
export function haloList<T = Record<string, unknown>>(body: unknown, key: string): T[] {
  if (Array.isArray(body)) return body as T[];
  if (body && typeof body === "object") {
    const v = (body as Record<string, unknown>)[key];
    if (Array.isArray(v)) return v as T[];
  }
  return [];
}

/* ------------------------------------------------------------------ quantities */

/** Seats are whole, non-negative numbers. */
export function safeQuantity(n: unknown): number {
  const x = Math.floor(Number(n));
  return Number.isFinite(x) && x > 0 ? Math.min(x, 1_000_000) : 0;
}

export type Plan = { action: "set" | "unchanged"; from: number | null; to: number };

/** What a sync would do for one client: never below 0, and nothing when the PSA already has the right number. */
export function planQuantity(current: number | null | undefined, activeLearners: number): Plan {
  const to = safeQuantity(activeLearners);
  const from = current === null || current === undefined || !Number.isFinite(Number(current)) ? null : Number(current);
  return { action: from !== null && from === to ? "unchanged" : "set", from, to };
}

/* ------------------------------------------------------------------ errors and retries */

export type PsaErrorCode = "auth" | "forbidden" | "not_found" | "rate_limited" | "bad_request" | "server" | "network" | "refused";

export function errorCode(status: number | null): PsaErrorCode {
  if (status === null) return "network";
  if (status === 401) return "auth";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server";
  return "bad_request";
}

export const MAX_TRIES = 3;
export const MAX_WAIT_MS = 8_000;

/** How long to wait before retrying a 429: Retry-After (seconds or a date) when given, else 1s, 2s, 4s; capped. */
export function retryAfterMs(header: string | null | undefined, attempt: number, now = Date.now()): number {
  const fallback = Math.min(MAX_WAIT_MS, 1000 * 2 ** Math.max(0, attempt - 1));
  if (!header) return fallback;
  const h = header.trim();
  if (/^\d+(\.\d+)?$/.test(h)) return Math.min(MAX_WAIT_MS, Math.max(0, Math.round(Number(h) * 1000)));
  const at = Date.parse(h);
  return Number.isFinite(at) ? Math.min(MAX_WAIT_MS, Math.max(0, at - now)) : fallback;
}

/** A short, log-safe message from a PSA error body: no credentials, no markup, at most 200 characters. */
export function safeMessage(text: unknown, secrets: string[] = []): string {
  let s = typeof text === "string" ? text : "";
  try {
    const j = JSON.parse(s) as Record<string, unknown>;
    const m = j.message ?? j.Message ?? j.error_description ?? (Array.isArray(j.errors) ? j.errors.join("; ") : j.error);
    if (typeof m === "string") s = m;
  } catch {
    /* plain text */
  }
  s = s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  for (const x of secrets) if (x && x.length >= 4) s = s.split(x).join("[redacted]");
  return s.slice(0, 200);
}

/* ------------------------------------------------------------------ tickets */

export type TicketInput = { companyId: string; boardId: string | null; priorityId: string | null; summary: string; details: string };

export type OverdueFacts = {
  clientName: string;
  dueAt: string;
  total: number;
  completed: number;
  people: { email: string; name: string | null; behind: string }[];
  link: string;
};

const day = (iso: string) => new Date(iso).toISOString().slice(0, 10);

export function overdueSummary(f: OverdueFacts): string {
  const unfinished = f.total - f.completed;
  return `Security awareness training overdue: ${f.clientName} (${unfinished} of ${f.total} unfinished, due ${day(f.dueAt)})`;
}

/** The ticket body: who is unfinished (first 50) and where to see the client. Plain text; every PSA accepts it. */
export function overdueDetails(f: OverdueFacts): string {
  const unfinished = f.total - f.completed;
  const lines = f.people.slice(0, 50).map((p) => `- ${p.name ? `${p.name} <${p.email}>` : p.email}: behind on ${p.behind}`);
  const more = f.people.length > 50 ? [`- and ${f.people.length - 50} more`] : [];
  return [
    `${f.clientName} passed its training due date (${day(f.dueAt)}) with ${unfinished} of ${f.total} people unfinished.`,
    "",
    ...(lines.length ? ["Unfinished:", ...lines, ...more, ""] : []),
    `Client page: ${f.link}`,
    "",
    "Opened automatically by Dry Run Cyber billing sync. A note is added as people finish; it closes (or gets a final note) when everyone is done.",
  ].join("\n");
}

export function progressNote(f: { total: number; completed: number }): string {
  return `Still overdue: ${f.completed} of ${f.total} finished, ${f.total - f.completed} to go.`;
}

export function completedNote(f: { total: number }): string {
  return `All ${f.total} people have finished their security awareness training. Nothing left to chase.`;
}

/* ------------------------------------------------------------------ nightly schedule */

export const DEFAULT_SYNC_HOUR_UTC = 7;

export function syncHour(raw: string | undefined): number {
  const n = raw === undefined || raw === "" ? NaN : Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 23 ? n : DEFAULT_SYNC_HOUR_UTC;
}

/** The UTC day a nightly sync belongs to, and whether it is due: once a day, at or after the sync hour. */
export function nightlyDue(now: number, hourUtc: number, lastDay: string | null): { due: boolean; day: string } {
  const d = new Date(now);
  const dayKey = d.toISOString().slice(0, 10);
  return { due: d.getUTCHours() >= hourUtc && lastDay !== dayKey, day: dayKey };
}
