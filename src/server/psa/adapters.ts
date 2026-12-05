// One small client per PSA, all with the same shape (PsaClient), so sync and tickets don't care which PSA a partner
// uses. Endpoint references are in src/server/psa/core.ts. Every request:
//   - goes only to the host the partner configured (checked again on every call, redirects never followed),
//   - times out after 15 seconds,
//   - retries 429s (honouring Retry-After, capped) and, for reads only, one 5xx or network failure,
//   - never logs or returns credentials; PSA error text is trimmed and scrubbed of the partner's secrets.
import type { Env } from "@/server/env";
import { resolvesPrivate } from "@/server/api/webhooks";
import { validateWebhookUrl } from "@/server/api/core";
import {
  AUTOTASK_ZONE_LOOKUP,
  CW_API_PATH,
  MAX_TRIES,
  atAdjustmentBody,
  atHeaders,
  atNoteBody,
  atQuery,
  atTicketBody,
  autotaskZoneOk,
  cwAdditionsPath,
  cwAgreementsPath,
  cwCompanySearch,
  cwHeaders,
  cwNoteBody,
  cwQuantityPatch,
  cwStatusPatch,
  cwTicketBody,
  errorCode,
  haloCloseBody,
  haloLineUpdate,
  haloList,
  haloNoteBody,
  haloTicketBody,
  haloTokenForm,
  isLoopbackDevUrl,
  normalizeCwSite,
  normalizeHaloTenant,
  pickValue,
  retryAfterMs,
  safeMessage,
  type AtCreds,
  type CwCreds,
  type HaloCreds,
  type Picklist,
  type PsaCreds,
  type PsaErrorCode,
  type PsaKind,
  type TicketInput,
} from "@/server/psa/core";

const TIMEOUT_MS = 15_000;
const USER_AGENT = "DryRunCyber-BillingSync/1.0 (+https://dryruncyber.com/developers)";

export class PsaError extends Error {
  constructor(
    message: string,
    public status: number | null,
    public code: PsaErrorCode,
  ) {
    super(message);
  }
}

/* ------------------------------------------------------------------ where a connection may point */

export const devLocalPsa = (env: Env) => env.DRC_DEV_LOCAL_PSA === "1";

/**
 * The PSA host must be a public https host (the same rules as webhook URLs: no private, loopback, link-local or
 * reserved addresses, no credentials in the URL, standard port, and a DNS answer that isn't private). With
 * DRC_DEV_LOCAL_PSA=1 (local development only) the literal http://127.0.0.1:<port> is allowed, for the mock PSAs.
 */
export async function checkPsaUrl(env: Env, raw: string, opts: { dns?: boolean } = {}): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (devLocalPsa(env) && isLoopbackDevUrl(raw)) return { ok: true };
  const v = validateWebhookUrl(raw);
  if (!v.ok) return { ok: false, reason: v.reason.replace("Webhook URLs must use https.", "The PSA address must use https.").replace("Enter the URL that should receive events.", "Enter your PSA's address.") };
  if (opts.dns !== false && (await resolvesPrivate(new URL(v.url).hostname))) return { ok: false, reason: "That hostname resolves to a private address." };
  return { ok: true };
}

/* ------------------------------------------------------------------ HTTP */

type Http = { env: Env; base: string; secrets: string[]; headers: () => Promise<Record<string, string>> };
type Res = { status: number; body: unknown; text: string };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(h: Http, method: string, path: string, body?: unknown, opts: { form?: string; noAuth?: boolean; idempotent?: boolean } = {}): Promise<Res> {
  const url = `${h.base.replace(/\/$/, "")}${path}`;
  // Only ever the configured host (path can't smuggle another one in), and its rules are checked again on each call.
  if (new URL(url).origin !== new URL(h.base).origin) throw new PsaError("Refused: request outside the configured PSA host.", null, "refused");
  const check = await checkPsaUrl(h.env, new URL(h.base).origin + "/", { dns: false });
  if (!check.ok) throw new PsaError(`PSA address refused: ${check.reason}`, null, "refused");
  const idempotent = opts.idempotent ?? method === "GET";
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          "user-agent": USER_AGENT,
          accept: "application/json",
          ...(opts.noAuth ? {} : await h.headers()),
          ...(opts.form ? { "content-type": "application/x-www-form-urlencoded" } : body !== undefined ? { "content-type": "application/json" } : {}),
        },
        body: opts.form ?? (body !== undefined ? JSON.stringify(body) : undefined),
      });
    } catch (err) {
      if (idempotent && attempt < 2) {
        await sleep(500);
        continue;
      }
      throw new PsaError(err instanceof Error && err.name === "TimeoutError" ? "The PSA didn't answer within 15 seconds." : "Couldn't reach the PSA.", null, "network");
    }
    const text = (await res.text()).slice(0, 2_000_000);
    if (res.status === 429 && attempt < MAX_TRIES) {
      await sleep(retryAfterMs(res.headers.get("retry-after"), attempt));
      continue;
    }
    if (res.status >= 500 && idempotent && attempt < 2) {
      await sleep(500);
      continue;
    }
    if (res.status >= 300 && res.status < 400) throw new PsaError("The PSA answered with a redirect; check the address (redirects aren't followed).", res.status, "bad_request");
    if (res.status >= 400) {
      const code = errorCode(res.status);
      const why =
        code === "auth"
          ? "The PSA refused the credentials (401). Check them, or that the API user is still active."
          : code === "forbidden"
            ? "The API user isn't allowed to do this (403). See the minimum permissions below."
            : code === "not_found"
              ? "Not found in the PSA (404)."
              : code === "rate_limited"
                ? "The PSA is rate limiting us (429); tried 3 times. It will be retried on the next sync."
                : `The PSA answered ${res.status}.`;
      const detail = safeMessage(text, h.secrets);
      throw new PsaError(detail && code !== "auth" ? `${why} ${detail}` : why, res.status, code);
    }
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    return { status: res.status, body: parsed, text };
  }
}

/* ------------------------------------------------------------------ shared shape */

export type Option = { id: string; name: string; detail?: string | null; identifier?: string | null; quantity?: number | null };
export type MappingRef = { companyId: string; agreementId: string; lineId: string };

export interface PsaClient {
  kind: PsaKind;
  base: string;
  /** Proves the credentials work; returns a short description of what we connected to. */
  test(): Promise<string>;
  companies(q: string): Promise<Option[]>;
  agreements(companyId: string): Promise<Option[]>;
  lines(agreementId: string): Promise<Option[]>;
  readQuantity(m: MappingRef): Promise<number>;
  writeQuantity(m: MappingRef, from: number, to: number): Promise<number>;
  boards(): Promise<Option[]>;
  priorities(): Promise<Option[]>;
  createTicket(t: TicketInput): Promise<string>;
  addNote(ticketId: string, text: string): Promise<void>;
  closeTicket(ticketId: string, boardId: string | null): Promise<boolean>;
  isOpen(ticketId: string): Promise<boolean | null>;
}

const num = (v: string) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) throw new PsaError("Bad id.", null, "bad_request");
  return n;
};
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const asArray = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

/* ------------------------------------------------------------------ ConnectWise PSA */

function connectwise(env: Env, origin: string, c: CwCreds): PsaClient {
  const h: Http = { env, base: `${origin}${CW_API_PATH}`, secrets: [c.privateKey, c.publicKey], headers: async () => cwHeaders(c) };
  // The h.base includes a path; call() compares origins, so the path is free.
  return {
    kind: "connectwise",
    base: origin,
    async test() {
      await call(h, "GET", "/company/companies?pageSize=1&fields=id");
      return `ConnectWise PSA at ${new URL(origin).host}, company ${c.companyId}`;
    },
    async companies(q) {
      const r = await call(h, "GET", cwCompanySearch(q));
      return asArray(r.body).map((x) => ({ id: str(x.id), name: str(x.name), detail: str(x.identifier) || null }));
    },
    async agreements(companyId) {
      const r = await call(h, "GET", cwAgreementsPath(num(companyId)));
      return asArray(r.body).map((x) => ({ id: str(x.id), name: str(x.name), detail: str((x.type as Record<string, unknown> | undefined)?.name) || null }));
    },
    async lines(agreementId) {
      const r = await call(h, "GET", cwAdditionsPath(num(agreementId)));
      return asArray(r.body)
        .filter((x) => !x.cancelledDate)
        .map((x) => {
          const product = (x.product ?? {}) as Record<string, unknown>;
          const identifier = str(product.identifier) || null;
          return { id: str(x.id), name: [identifier, str(x.description)].filter(Boolean).join(" · ") || `Addition ${x.id}`, identifier, quantity: Number(x.quantity ?? 0) };
        });
    },
    async readQuantity(m) {
      const r = await call(h, "GET", `/finance/agreements/${num(m.agreementId)}/additions/${num(m.lineId)}?fields=id,quantity,cancelledDate`);
      const b = (r.body ?? {}) as Record<string, unknown>;
      if (b.cancelledDate) throw new PsaError("That agreement addition is cancelled.", 404, "not_found");
      return Number(b.quantity ?? 0);
    },
    async writeQuantity(m, _from, to) {
      const r = await call(h, "PATCH", `/finance/agreements/${num(m.agreementId)}/additions/${num(m.lineId)}`, cwQuantityPatch(to), { idempotent: true });
      return r.status;
    },
    async boards() {
      const r = await call(h, "GET", `/service/boards?conditions=${encodeURIComponent("inactiveFlag = false")}&pageSize=200&fields=id,name`);
      return asArray(r.body).map((x) => ({ id: str(x.id), name: str(x.name) }));
    },
    async priorities() {
      const r = await call(h, "GET", "/service/priorities?pageSize=100&fields=id,name");
      return asArray(r.body).map((x) => ({ id: str(x.id), name: str(x.name) }));
    },
    async createTicket(t) {
      const r = await call(h, "POST", "/service/tickets", cwTicketBody(t));
      return str((r.body as Record<string, unknown>)?.id);
    },
    async addNote(ticketId, text) {
      await call(h, "POST", `/service/tickets/${num(ticketId)}/notes`, cwNoteBody(text));
    },
    async closeTicket(ticketId, boardId) {
      if (!boardId) return false;
      const r = await call(h, "GET", `/service/boards/${num(boardId)}/statuses?conditions=${encodeURIComponent("closedStatus = true and inactive = false")}&fields=id,name&pageSize=10`);
      const closed = asArray(r.body)[0];
      if (!closed) return false;
      await call(h, "PATCH", `/service/tickets/${num(ticketId)}`, cwStatusPatch(Number(closed.id)), { idempotent: true });
      return true;
    },
    async isOpen(ticketId) {
      try {
        const r = await call(h, "GET", `/service/tickets/${num(ticketId)}?fields=id,closedFlag`);
        return !(r.body as Record<string, unknown>)?.closedFlag;
      } catch (err) {
        if (err instanceof PsaError && err.code === "not_found") return null;
        throw err;
      }
    },
  };
}

/* ------------------------------------------------------------------ Autotask */

/** Finds the API user's zone. The lookup host is fixed (or the local mock in dev); the answer must be an Autotask host. */
export async function autotaskZone(env: Env, username: string, devLookupBase?: string | null): Promise<string> {
  const dev = devLocalPsa(env) && devLookupBase && isLoopbackDevUrl(devLookupBase) ? devLookupBase.replace(/\/$/, "") : null;
  const lookup = dev ? `${dev}/atservicesrest/v1.0/zoneInformation` : AUTOTASK_ZONE_LOOKUP;
  const h: Http = { env, base: new URL(lookup).origin, secrets: [], headers: async () => ({}) };
  const r = await call(h, "GET", `${new URL(lookup).pathname}?user=${encodeURIComponent(username)}`, undefined, { noAuth: true });
  const zone = (r.body ?? {}) as Record<string, unknown>;
  if (dev && typeof zone.url === "string" && isLoopbackDevUrl(zone.url.replace(/\/$/, ""))) return zone.url.replace(/\/?$/, "/");
  const ok = autotaskZoneOk(zone.url);
  if (!ok) throw new PsaError("Autotask didn't return a zone for that API user. Check the username.", r.status, "not_found");
  return ok;
}

function autotask(env: Env, zoneBase: string, c: AtCreds): PsaClient {
  const base = zoneBase.replace(/\/$/, "");
  const h: Http = { env, base, secrets: [c.secret, c.integrationCode], headers: async () => atHeaders(c) };
  const query = async (entity: string, filter: Parameters<typeof atQuery>[0], fields?: string[]) =>
    asArray(((await call(h, "POST", `/v1.0/${entity}/query`, atQuery(filter, fields), { idempotent: true })).body as Record<string, unknown>)?.items);
  let ticketFields: Record<string, Picklist[]> | null = null;
  let noteFields: Record<string, Picklist[]> | null = null;
  const picklists = async (entity: string) => {
    const r = await call(h, "GET", `/v1.0/${entity}/entityInformation/fields`);
    const out: Record<string, Picklist[]> = {};
    for (const f of asArray((r.body as Record<string, unknown>)?.fields)) if (f.isPickList) out[str(f.name)] = asArray(f.picklistValues) as unknown as Picklist[];
    return out;
  };
  const tf = async () => (ticketFields ??= await picklists("Tickets"));
  const completeStatus = async () => pickValue((await tf()).status, { label: /^complete$/i, fallback: 5 });
  const nowIso = () => new Date().toISOString();
  return {
    kind: "autotask",
    base: zoneBase,
    async test() {
      await query("Companies", [{ op: "eq", field: "id", value: 0 }], ["id"]);
      return `Autotask (${new URL(zoneBase).host}) as ${c.username}`;
    },
    async companies(q) {
      const term = q.trim().slice(0, 60);
      const items = await query("Companies", [{ op: "eq", field: "isActive", value: true }, ...(term ? [{ op: "contains", field: "companyName", value: term }] : [])], ["id", "companyName", "companyNumber"]);
      return items.slice(0, 50).map((x) => ({ id: str(x.id), name: str(x.companyName), detail: str(x.companyNumber) || null }));
    },
    async agreements(companyId) {
      // Recurring Service contracts (contractType 7) are the ones that carry per-unit services.
      const items = await query("Contracts", [
        { op: "eq", field: "companyID", value: num(companyId) },
        { op: "eq", field: "contractType", value: 7 },
      ], ["id", "contractName", "status", "endDate"]);
      return items.map((x) => ({ id: str(x.id), name: str(x.contractName), detail: x.endDate ? `ends ${str(x.endDate).slice(0, 10)}` : null }));
    },
    async lines(agreementId) {
      const services = await query("ContractServices", [{ op: "eq", field: "contractID", value: num(agreementId) }], ["id", "serviceID", "internalDescription", "invoiceDescription"]);
      if (!services.length) return [];
      const ids = [...new Set(services.map((s) => Number(s.serviceID)).filter(Boolean))];
      const names = new Map((await query("Services", [{ op: "in", field: "id", value: ids }], ["id", "name"])).map((s) => [Number(s.id), str(s.name)]));
      const units = await query("ContractServiceUnits", [
        { op: "in", field: "contractServiceID", value: services.map((s) => Number(s.id)) },
        { op: "lte", field: "startDate", value: nowIso() },
        { op: "gte", field: "endDate", value: nowIso() },
      ]);
      const unitsBy = new Map<number, number>();
      for (const u of units) unitsBy.set(Number(u.contractServiceID), (unitsBy.get(Number(u.contractServiceID)) ?? 0) + Number(u.units ?? 0));
      return services.map((s) => {
        const name = names.get(Number(s.serviceID)) ?? `Service ${s.serviceID}`;
        return { id: str(s.id), name, identifier: name, detail: str(s.invoiceDescription || s.internalDescription) || null, quantity: unitsBy.get(Number(s.id)) ?? 0 };
      });
    },
    async readQuantity(m) {
      const svc = await query("ContractServices", [{ op: "eq", field: "id", value: num(m.lineId) }], ["id", "contractID"]);
      if (!svc.length || Number(svc[0].contractID) !== num(m.agreementId)) throw new PsaError("That contract service no longer exists on the contract.", 404, "not_found");
      // ContractServiceUnits only returns periods with units > 0; none covering today means 0.
      const units = await query("ContractServiceUnits", [
        { op: "eq", field: "contractServiceID", value: num(m.lineId) },
        { op: "lte", field: "startDate", value: nowIso() },
        { op: "gte", field: "endDate", value: nowIso() },
      ]);
      return units.reduce((n, u) => n + Number(u.units ?? 0), 0);
    },
    async writeQuantity(m, from, to) {
      const r = await call(h, "POST", "/v1.0/ContractServiceAdjustments", atAdjustmentBody({ contractId: num(m.agreementId), contractServiceId: num(m.lineId), current: from, target: to, now: Date.now() }));
      return r.status;
    },
    async boards() {
      return ((await tf()).queueID ?? []).filter((p) => p.isActive !== false).map((p) => ({ id: str(p.value), name: p.label }));
    },
    async priorities() {
      return ((await tf()).priority ?? []).filter((p) => p.isActive !== false).map((p) => ({ id: str(p.value), name: p.label }));
    },
    async createTicket(t) {
      const statusNew = pickValue((await tf()).status, { label: /^new$/i, fallback: 1 });
      const r = await call(h, "POST", "/v1.0/Tickets", atTicketBody({ ...t, statusNew, now: Date.now() }));
      return str((r.body as Record<string, unknown>)?.itemId);
    },
    async addNote(ticketId, text) {
      noteFields ??= await picklists("TicketNotes");
      const picks = { noteType: pickValue(noteFields.noteType, { fallback: 1 }), publish: pickValue(noteFields.publish, { label: /internal/i, fallback: 1 }) };
      await call(h, "POST", `/v1.0/Tickets/${num(ticketId)}/Notes`, atNoteBody(num(ticketId), text, picks));
    },
    async closeTicket(ticketId) {
      await call(h, "PATCH", "/v1.0/Tickets", { id: num(ticketId), status: await completeStatus() }, { idempotent: true });
      return true;
    },
    async isOpen(ticketId) {
      try {
        const r = await call(h, "GET", `/v1.0/Tickets/${num(ticketId)}`);
        const item = ((r.body as Record<string, unknown>)?.item ?? {}) as Record<string, unknown>;
        return Number(item.status) !== (await completeStatus());
      } catch (err) {
        if (err instanceof PsaError && err.code === "not_found") return null;
        throw err;
      }
    },
  };
}

/* ------------------------------------------------------------------ HaloPSA */

const haloTokens = new Map<string, { token: string; until: number }>();

function halo(env: Env, origin: string, c: HaloCreds): PsaClient {
  const key = `${origin}|${c.clientId}`;
  const tokenHttp: Http = { env, base: origin, secrets: [c.clientSecret], headers: async () => ({}) };
  async function token(): Promise<string> {
    const hit = haloTokens.get(key);
    if (hit && hit.until > Date.now()) return hit.token;
    const r = await call(tokenHttp, "POST", "/auth/token", undefined, { form: haloTokenForm(c), noAuth: true, idempotent: true });
    const b = (r.body ?? {}) as Record<string, unknown>;
    if (typeof b.access_token !== "string") throw new PsaError("HaloPSA didn't return an access token.", r.status, "auth");
    haloTokens.set(key, { token: b.access_token, until: Date.now() + Math.max(60, Number(b.expires_in ?? 3600) - 60) * 1000 });
    return b.access_token;
  }
  const h: Http = { env, base: origin, secrets: [c.clientSecret], headers: async () => ({ authorization: `Bearer ${await token()}` }) };
  const invoice = async (id: string) => (await call(h, "GET", `/api/RecurringInvoice/${num(id)}?includedetails=true`)).body as Record<string, unknown> | null;
  const lineOf = (inv: Record<string, unknown> | null, lineId: string) => asArray(inv?.lines).find((l) => str(l.id) === lineId);
  return {
    kind: "halo",
    base: origin,
    async test() {
      haloTokens.delete(key);
      await call(h, "GET", "/api/Client?count=1");
      return `HaloPSA at ${new URL(origin).host}`;
    },
    async companies(q) {
      const term = q.trim().slice(0, 60);
      const r = await call(h, "GET", `/api/Client?count=50${term ? `&search=${encodeURIComponent(term)}` : ""}`);
      return haloList(r.body, "clients").map((x) => ({ id: str(x.id), name: str(x.name) }));
    },
    async agreements(companyId) {
      const r = await call(h, "GET", `/api/RecurringInvoice?client_id=${num(companyId)}&includelines=true`);
      return haloList(r.body, "invoices").map((x) => ({
        id: str(x.id),
        name: str(x.reference || x.invoice_number || x.thirdpartyinvoicenumber) || `Recurring invoice ${x.id}`,
        detail: `${asArray(x.lines).length} line${asArray(x.lines).length === 1 ? "" : "s"}`,
      }));
    },
    async lines(agreementId) {
      return asArray((await invoice(agreementId))?.lines).map((l) => {
        const code = str(l.item_code) || null;
        return { id: str(l.id), name: str(l.item_shortdescription || l.description) || code || `Line ${l.id}`, identifier: code, quantity: Number(l.qty_order ?? 0) };
      });
    },
    async readQuantity(m) {
      const inv = await invoice(m.agreementId);
      if (inv?.client_id !== undefined && str(inv.client_id) !== m.companyId) throw new PsaError("That recurring invoice now belongs to a different client.", 404, "not_found");
      const line = lineOf(inv, m.lineId);
      if (!line) throw new PsaError("That line is no longer on the recurring invoice.", 404, "not_found");
      return Number(line.qty_order ?? 0);
    },
    async writeQuantity(m, _from, to) {
      const r = await call(h, "POST", "/api/RecurringInvoice/updatelines", haloLineUpdate(num(m.agreementId), num(m.lineId), to), { idempotent: true });
      // Read back: Halo answers 200 even when a field it didn't recognise was ignored.
      const now = Number(lineOf(await invoice(m.agreementId), m.lineId)?.qty_order ?? NaN);
      if (now !== to) throw new PsaError(`HaloPSA accepted the update but the line still shows ${Number.isNaN(now) ? "no quantity" : now}.`, r.status, "bad_request");
      return r.status;
    },
    async boards() {
      const r = await call(h, "GET", "/api/Team");
      return haloList(r.body, "teams").map((x) => ({ id: str(x.id), name: str(x.name) }));
    },
    async priorities() {
      const r = await call(h, "GET", "/api/Priority");
      const seen = new Set<string>();
      return haloList(r.body, "priorities")
        .map((x) => ({ id: str(x.priorityid ?? x.id), name: str(x.name) }))
        .filter((p) => p.id && !seen.has(p.id) && seen.add(p.id));
    },
    async createTicket(t) {
      const r = await call(h, "POST", "/api/Tickets", haloTicketBody(t));
      const b = Array.isArray(r.body) ? (r.body[0] as Record<string, unknown>) : (r.body as Record<string, unknown>);
      return str(b?.id);
    },
    async addNote(ticketId, text) {
      await call(h, "POST", "/api/Actions", haloNoteBody(num(ticketId), text));
    },
    async closeTicket(ticketId) {
      await call(h, "POST", "/api/Tickets", haloCloseBody(num(ticketId)), { idempotent: true });
      return true;
    },
    async isOpen(ticketId) {
      try {
        const r = await call(h, "GET", `/api/Tickets/${num(ticketId)}`);
        return Number((r.body as Record<string, unknown>)?.status_id) !== 9;
      } catch (err) {
        if (err instanceof PsaError && err.code === "not_found") return null;
        throw err;
      }
    },
  };
}

/* ------------------------------------------------------------------ factory */

/** Where a new connection points, from what the partner typed. Throws a PsaError with a partner-facing message. */
export async function resolveBase(env: Env, kind: PsaKind, input: { url?: string; username?: string; devZoneLookup?: string | null }): Promise<string> {
  let base: string | null;
  if (kind === "autotask") base = await autotaskZone(env, input.username ?? "", input.devZoneLookup);
  else base = kind === "connectwise" ? normalizeCwSite(input.url ?? "") : normalizeHaloTenant(input.url ?? "");
  if (!base) throw new PsaError(kind === "connectwise" ? "Enter your ConnectWise site, like na.myconnectwise.net." : "Enter your HaloPSA address, like copperline.halopsa.com.", null, "bad_request");
  const origin = new URL(base).origin;
  const check = await checkPsaUrl(env, `${origin}/`);
  if (!check.ok) throw new PsaError(check.reason, null, "refused");
  return kind === "autotask" ? base : origin;
}

export function clientFor(env: Env, kind: PsaKind, base: string, creds: PsaCreds): PsaClient {
  if (kind === "connectwise") return connectwise(env, base, creds as CwCreds);
  if (kind === "autotask") return autotask(env, base, creds as AtCreds);
  return halo(env, base, creds as HaloCreds);
}
