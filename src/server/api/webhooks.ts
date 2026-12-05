// Signed outbound webhooks. Events go into a D1 outbox (webhook_deliveries) in the same request that caused them,
// then get sent in the background (waitUntil) and retried with backoff by the five-minute cron task
// (src/server/tasks/webhooks-tick.ts) and opportunistically on later API traffic. Nothing is lost if a send fails.
import type { D1Database, Env } from "@/server/env";
import { newId } from "@/server/crypto";
import { ensureApi } from "@/server/api/store";
import {
  EVENT_TYPES,
  generateWebhookSecret,
  isPrivateAddress,
  MAX_ATTEMPTS,
  nextRetryDelayMs,
  signatureHeader,
  validateWebhookUrl,
  type EventType,
  type Principal,
} from "@/server/api/core";

export const API_VERSION = "2026-12-01";
const USER_AGENT = "DryRunCyber-Webhooks/1.0 (+https://dryruncyber.com/developers)";
const SEND_TIMEOUT_MS = 10_000;
export const MAX_ENDPOINTS = 10;

/* ------------------------------------------------------------------ secrets at rest */

/**
 * Webhook secrets have to be readable to sign with, so they can't be hashed like API keys. With the optional Worker
 * secret WEBHOOK_SECRETS_KEY (32 random bytes, base64) they are stored AES-GCM encrypted ("enc1:"); without it they
 * are stored as-is ("raw:"), readable only to someone who can already read the database. Both forms keep working
 * if the key is added later.
 */
export async function aesKey(env: Env): Promise<CryptoKey | null> {
  const raw = env.WEBHOOK_SECRETS_KEY;
  if (!raw) return null;
  try {
    const bytes = Uint8Array.from(atob(raw.trim()), (c) => c.charCodeAt(0));
    if (bytes.length !== 32) return null;
    return await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  } catch {
    return null;
  }
}
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function seal(env: Env, secret: string): Promise<string> {
  const key = await aesKey(env);
  if (!key) return `raw:${secret}`;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(secret)));
  return `enc1:${b64(iv)}:${b64(ct)}`;
}

export async function unseal(env: Env, stored: string): Promise<string | null> {
  if (stored.startsWith("raw:")) return stored.slice(4);
  if (!stored.startsWith("enc1:")) return null;
  const key = await aesKey(env);
  if (!key) return null;
  const [, iv, ct] = stored.split(":");
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(ct)));
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ URL checks with DNS */

/** Local development only (wrangler dev with --var DRC_DEV_LOCAL_WEBHOOKS:1): lets a receiver on 127.0.0.1 be used. */
export function devLocalWebhooks(env: Env): boolean {
  return env.DRC_DEV_LOCAL_WEBHOOKS === "1";
}
function isDevLocalUrl(env: Env, url: string): boolean {
  // Only the literal spelling, so other encodings of loopback (2130706433, 0x7f000001, [::1]) never ride on the flag.
  return devLocalWebhooks(env) && /^http:\/\/127\.0\.0\.1:\d{2,5}\/[A-Za-z0-9/_-]*$/.test(url.trim());
}

/**
 * A public name can still point at a private address. Ask DNS-over-HTTPS what it resolves to and refuse private
 * answers. If DNS can't be asked, the check passes: Workers' outbound fetch can't reach private networks anyway,
 * this is the second line.
 */
export async function resolvesPrivate(host: string): Promise<boolean> {
  for (const type of ["A", "AAAA"]) {
    try {
      const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, {
        headers: { accept: "application/dns-json" },
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) continue;
      const body = (await res.json()) as { Answer?: { type: number; data: string }[] };
      for (const a of body.Answer ?? []) if ((a.type === 1 || a.type === 28) && isPrivateAddress(a.data)) return true;
    } catch {
      /* unreachable resolver: see above */
    }
  }
  return false;
}

export async function checkWebhookUrl(env: Env, raw: string): Promise<{ ok: true; url: string } | { ok: false; reason: string }> {
  if (isDevLocalUrl(env, raw)) return { ok: true, url: new URL(raw).toString() };
  const v = validateWebhookUrl(raw);
  if (!v.ok) return v;
  if (await resolvesPrivate(new URL(v.url).hostname)) return { ok: false, reason: "That hostname resolves to a private address." };
  return v;
}

/* ------------------------------------------------------------------ endpoints */

type EndpointRow = {
  id: string;
  owner_kind: "partner" | "org";
  owner_id: string;
  url: string;
  events: string;
  secret: string;
  secret_last4: string;
  active: number;
  created_at: number;
  last_status: number | null;
  last_error: string | null;
  last_attempt_at: number | null;
  last_success_at: number | null;
  failures: number;
};

export type EndpointView = {
  id: string;
  url: string;
  events: string[];
  active: boolean;
  secretLast4: string;
  createdAt: number;
  lastStatus: number | null;
  lastError: string | null;
  lastAttemptAt: number | null;
  lastSuccessAt: number | null;
  failures: number;
};

const parseEvents = (s: string): string[] => {
  try {
    const v = JSON.parse(s) as unknown;
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};

const endpointView = (r: EndpointRow): EndpointView => ({
  id: r.id,
  url: r.url,
  events: parseEvents(r.events),
  active: !!r.active,
  secretLast4: r.secret_last4,
  createdAt: r.created_at,
  lastStatus: r.last_status,
  lastError: r.last_error,
  lastAttemptAt: r.last_attempt_at,
  lastSuccessAt: r.last_success_at,
  failures: r.failures,
});

export function cleanEvents(input: unknown): EventType[] | null {
  if (!Array.isArray(input)) return null;
  const set = new Set(input.map(String));
  const events = EVENT_TYPES.filter((e) => set.has(e));
  return events.length ? events : null;
}

export async function listEndpoints(db: D1Database, owner: Principal): Promise<EndpointView[]> {
  await ensureApi(db);
  const { results } = await db
    .prepare("SELECT * FROM webhook_endpoints WHERE owner_kind = ? AND owner_id = ? ORDER BY created_at")
    .bind(owner.kind, owner.id)
    .all<EndpointRow>();
  return results.map(endpointView);
}

/** Registers an endpoint. Its signing secret is returned this once. */
export async function createEndpoint(
  db: D1Database,
  env: Env,
  owner: Principal,
  input: { url: string; events: EventType[]; userId: string },
): Promise<{ secret: string; endpoint: EndpointView }> {
  await ensureApi(db);
  const count = await db
    .prepare("SELECT COUNT(*) AS n FROM webhook_endpoints WHERE owner_kind = ? AND owner_id = ?")
    .bind(owner.kind, owner.id)
    .first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_ENDPOINTS) throw new Error(`You can register up to ${MAX_ENDPOINTS} endpoints.`);
  const check = await checkWebhookUrl(env, input.url);
  if (!check.ok) throw new Error(check.reason);
  const secret = generateWebhookSecret();
  const row: EndpointRow = {
    id: newId("wh_"),
    owner_kind: owner.kind,
    owner_id: owner.id,
    url: check.url,
    events: JSON.stringify(input.events),
    secret: await seal(env, secret),
    secret_last4: secret.slice(-4),
    active: 1,
    created_at: Date.now(),
    last_status: null,
    last_error: null,
    last_attempt_at: null,
    last_success_at: null,
    failures: 0,
  };
  await db
    .prepare("INSERT INTO webhook_endpoints (id, owner_kind, owner_id, url, events, secret, secret_last4, active, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)")
    .bind(row.id, row.owner_kind, row.owner_id, row.url, row.events, row.secret, row.secret_last4, input.userId, row.created_at)
    .run();
  return { secret, endpoint: endpointView(row) };
}

export async function updateEndpoint(db: D1Database, owner: Principal, id: string, patch: { active?: boolean; events?: EventType[] }): Promise<boolean> {
  await ensureApi(db);
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (patch.active !== undefined) {
    sets.push("active = ?");
    vals.push(patch.active ? 1 : 0);
    if (patch.active) sets.push("failures = 0");
  }
  if (patch.events) {
    sets.push("events = ?");
    vals.push(JSON.stringify(patch.events));
  }
  if (!sets.length) return false;
  const res = await db
    .prepare(`UPDATE webhook_endpoints SET ${sets.join(", ")} WHERE id = ? AND owner_kind = ? AND owner_id = ?`)
    .bind(...vals, id, owner.kind, owner.id)
    .run();
  return !!res.meta?.changes;
}

export async function deleteEndpoint(db: D1Database, owner: Principal, id: string): Promise<boolean> {
  await ensureApi(db);
  const res = await db.prepare("DELETE FROM webhook_endpoints WHERE id = ? AND owner_kind = ? AND owner_id = ?").bind(id, owner.kind, owner.id).run();
  if (!res.meta?.changes) return false;
  await db.prepare("DELETE FROM webhook_deliveries WHERE endpoint_id = ?").bind(id).run();
  return true;
}

export type DeliveryView = {
  id: string;
  endpointId: string;
  eventId: string;
  type: string;
  status: "pending" | "sending" | "delivered" | "failed" | "cancelled";
  attempts: number;
  lastStatus: number | null;
  lastError: string | null;
  createdAt: number;
  deliveredAt: number | null;
  nextAttemptAt: number | null;
};

export async function recentDeliveries(db: D1Database, owner: Principal, limit = 40): Promise<DeliveryView[]> {
  await ensureApi(db);
  const { results } = await db
    .prepare(
      `SELECT d.id, d.endpoint_id, d.event_id, d.event_type, d.status, d.attempts, d.last_status, d.last_error, d.created_at, d.delivered_at, d.next_attempt_at
         FROM webhook_deliveries d JOIN webhook_endpoints w ON w.id = d.endpoint_id
        WHERE w.owner_kind = ? AND w.owner_id = ? ORDER BY d.created_at DESC LIMIT ?`,
    )
    .bind(owner.kind, owner.id, limit)
    .all<{
      id: string;
      endpoint_id: string;
      event_id: string;
      event_type: string;
      status: DeliveryView["status"];
      attempts: number;
      last_status: number | null;
      last_error: string | null;
      created_at: number;
      delivered_at: number | null;
      next_attempt_at: number | null;
    }>();
  return results.map((r) => ({
    id: r.id,
    endpointId: r.endpoint_id,
    eventId: r.event_id,
    type: r.event_type,
    status: r.status,
    attempts: r.attempts,
    lastStatus: r.last_status,
    lastError: r.last_error,
    createdAt: r.created_at,
    deliveredAt: r.delivered_at,
    nextAttemptAt: r.status === "pending" ? r.next_attempt_at : null,
  }));
}

/* ------------------------------------------------------------------ emitting */

export type WebhookEvent = { id: string; type: EventType; created: string; api_version: string; data: Record<string, unknown> };

function envelope(type: EventType, data: Record<string, unknown>, at = Date.now()): WebhookEvent {
  return { id: newId("evt_"), type, created: new Date(at).toISOString(), api_version: API_VERSION, data };
}

/**
 * Queues an event about one client org for every active endpoint that subscribed to it: the org's own endpoints
 * (direct customers) and its MSP's. Endpoints of anyone else never see it. Returns how many deliveries were queued.
 */
export async function emit(db: D1Database, type: EventType, orgId: string, data: Record<string, unknown>): Promise<number> {
  await ensureApi(db);
  const org = await db.prepare("SELECT partner_id FROM orgs WHERE id = ?").bind(orgId).first<{ partner_id: string | null }>();
  if (!org) return 0;
  const { results } = await db
    .prepare(
      `SELECT id, events FROM webhook_endpoints
        WHERE active = 1 AND ((owner_kind = 'org' AND owner_id = ?) OR (owner_kind = 'partner' AND owner_id = ?))`,
    )
    .bind(orgId, org.partner_id ?? "\u0000")
    .all<{ id: string; events: string }>();
  const targets = results.filter((r) => parseEvents(r.events).includes(type));
  if (!targets.length) return 0;
  const event = envelope(type, data);
  const payload = JSON.stringify(event);
  const now = Date.now();
  await db.batch(
    targets.map((t) =>
      db
        .prepare(
          "INSERT INTO webhook_deliveries (id, endpoint_id, event_id, event_type, org_id, payload, status, attempts, next_attempt_at, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)",
        )
        .bind(newId("dlv_"), t.id, event.id, type, orgId, payload, now, now),
    ),
  );
  return targets.length;
}

/** Emits without ever failing the action that caused it, then sends in the background. */
export async function emitSafely(db: D1Database, env: Env, type: EventType, orgId: string, data: Record<string, unknown>): Promise<void> {
  try {
    if (await emit(db, type, orgId, data)) await background(processOutbox(db, env, { limit: 20 }));
  } catch (err) {
    console.error("[webhooks] emit", type, err instanceof Error ? err.message : "error");
  }
}

/** Runs work after the response when the runtime allows it (ctx.waitUntil); otherwise waits for it. */
export async function background(work: Promise<unknown>): Promise<void> {
  const safe = work.catch((err) => console.error("[webhooks] background", err instanceof Error ? err.message : "error"));
  try {
    const mod = (await import(/* @vite-ignore */ "cloudflare:workers")) as { waitUntil?: (p: Promise<unknown>) => void };
    if (typeof mod.waitUntil === "function") {
      mod.waitUntil(safe);
      return;
    }
  } catch {
    /* not on Workers */
  }
  await safe;
}

/** Queues a `webhook.test` event for one endpoint and sends it right away; returns the outcome. */
export async function sendTest(db: D1Database, env: Env, owner: Principal, endpointId: string) {
  await ensureApi(db);
  const ep = await db
    .prepare("SELECT id FROM webhook_endpoints WHERE id = ? AND owner_kind = ? AND owner_id = ?")
    .bind(endpointId, owner.kind, owner.id)
    .first<{ id: string }>();
  if (!ep) return null;
  const event = envelope("webhook.test", { message: "A test event from Dry Run Cyber. If you can read this, your endpoint works.", endpoint_id: endpointId });
  const id = newId("dlv_");
  const now = Date.now();
  await db
    .prepare(
      "INSERT INTO webhook_deliveries (id, endpoint_id, event_id, event_type, org_id, payload, status, attempts, next_attempt_at, created_at) VALUES (?, ?, ?, 'webhook.test', NULL, ?, 'pending', 0, ?, ?)",
    )
    .bind(id, endpointId, event.id, JSON.stringify(event), now, now)
    .run();
  await processOutbox(db, env, { deliveryId: id });
  return db.prepare("SELECT status, last_status, last_error FROM webhook_deliveries WHERE id = ?").bind(id).first<{ status: string; last_status: number | null; last_error: string | null }>();
}

/* ------------------------------------------------------------------ delivering */

type DueRow = { id: string; endpoint_id: string; payload: string; attempts: number; next_attempt_at: number; event_type: string; event_id: string };
const LEASE_MS = 60_000;

/**
 * Sends due deliveries: pending ones whose time has come, and "sending" ones whose lease ran out (a send that died
 * mid-way). Each row is claimed with a conditional update first, so two runs never send the same delivery twice at once.
 */
export async function processOutbox(db: D1Database, env: Env, opts: { limit?: number; deliveryId?: string } = {}): Promise<{ sent: number; failed: number }> {
  await ensureApi(db);
  const now = Date.now();
  const { results } = opts.deliveryId
    ? await db.prepare("SELECT id, endpoint_id, payload, attempts, next_attempt_at, event_type, event_id FROM webhook_deliveries WHERE id = ?").bind(opts.deliveryId).all<DueRow>()
    : await db
        .prepare(
          "SELECT id, endpoint_id, payload, attempts, next_attempt_at, event_type, event_id FROM webhook_deliveries WHERE status IN ('pending', 'sending') AND next_attempt_at <= ? ORDER BY next_attempt_at LIMIT ?",
        )
        .bind(now, opts.limit ?? 25)
        .all<DueRow>();
  let sent = 0;
  let failed = 0;
  for (const d of results) {
    const claim = await db
      .prepare("UPDATE webhook_deliveries SET status = 'sending', next_attempt_at = ? WHERE id = ? AND status IN ('pending', 'sending') AND next_attempt_at = ?")
      .bind(now + LEASE_MS, d.id, d.next_attempt_at)
      .run();
    if (!claim.meta?.changes) continue;
    if (await deliver(db, env, d)) sent++;
    else failed++;
  }
  return { sent, failed };
}

async function deliver(db: D1Database, env: Env, d: DueRow): Promise<boolean> {
  const ep = await db.prepare("SELECT * FROM webhook_endpoints WHERE id = ?").bind(d.endpoint_id).first<EndpointRow>();
  if (!ep || !ep.active) {
    await db.prepare("UPDATE webhook_deliveries SET status = 'cancelled', next_attempt_at = NULL WHERE id = ?").bind(d.id).run();
    return false;
  }
  const attempts = d.attempts + 1;
  let status: number | null = null;
  let error: string | null = null;
  const secret = await unseal(env, ep.secret);
  // The URL is checked again at send time (rules may have tightened since it was saved).
  const check = isDevLocalUrl(env, ep.url) ? { ok: true as const } : validateWebhookUrl(ep.url);
  if (!secret) error = "Signing secret unavailable (WEBHOOK_SECRETS_KEY changed?)";
  else if (!check.ok) error = `URL refused: ${check.reason}`;
  else {
    const timestamp = Math.floor(Date.now() / 1000);
    try {
      const res = await fetch(ep.url, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        headers: {
          "content-type": "application/json",
          "user-agent": USER_AGENT,
          "x-drc-event": d.event_type,
          "x-drc-event-id": d.event_id,
          "x-drc-delivery": d.id,
          "x-drc-signature": await signatureHeader(secret, d.payload, timestamp),
        },
        body: d.payload,
      });
      status = res.status;
      // Don't keep (or wait for) whatever they sent back.
      await res.body?.cancel().catch(() => {});
      if (status >= 300 && status < 400) error = "Redirects aren't followed; point the webhook at the final URL.";
      else if (status < 200 || status >= 300) error = `HTTP ${status}`;
    } catch (err) {
      error = err instanceof Error && err.name === "TimeoutError" ? "Timed out after 10 seconds" : "Couldn't connect";
    }
  }
  const ok = error === null;
  const now = Date.now();
  const retryIn = ok ? null : nextRetryDelayMs(attempts);
  const final = ok ? "delivered" : retryIn === null || attempts >= MAX_ATTEMPTS ? "failed" : "pending";
  await db.batch([
    db
      .prepare("UPDATE webhook_deliveries SET status = ?, attempts = ?, last_status = ?, last_error = ?, next_attempt_at = ?, delivered_at = ? WHERE id = ?")
      .bind(final, attempts, status, error, final === "pending" ? now + (retryIn ?? 0) : null, ok ? now : null, d.id),
    ok
      ? db.prepare("UPDATE webhook_endpoints SET last_status = ?, last_error = NULL, last_attempt_at = ?, last_success_at = ?, failures = 0 WHERE id = ?").bind(status, now, now, ep.id)
      : db.prepare("UPDATE webhook_endpoints SET last_status = ?, last_error = ?, last_attempt_at = ?, failures = failures + 1 WHERE id = ?").bind(status, error, now, ep.id),
  ]);
  return ok;
}

/** Drops delivered and given-up deliveries after 30 days, so the log stays small. */
export async function pruneDeliveries(db: D1Database, now = Date.now()) {
  await ensureApi(db);
  await db.prepare("DELETE FROM webhook_deliveries WHERE status IN ('delivered', 'failed', 'cancelled') AND created_at < ?").bind(now - 30 * 86_400_000).run();
}
