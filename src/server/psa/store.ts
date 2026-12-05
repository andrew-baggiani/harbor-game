// PSA billing sync tables, created on first use like the API tables (src/server/api/store.ts). One connection per
// MSP partner. Every read and write here is scoped by partner_id; callers prove the signed-in user is that partner's
// admin first (assertPartnerAdmin in the route).
//
// Credentials are one JSON blob sealed with AES-GCM under WEBHOOK_SECRETS_KEY (the webhook secrets helper). Unlike
// webhook secrets, there is no plaintext fallback: without the key nothing is saved. The blob never leaves the
// server; the portal only ever sees the "connected as" line and the last four characters of the secret.
import type { D1Database, Env } from "@/server/env";
import { newId } from "@/server/crypto";
import { aesKey, seal, unseal } from "@/server/api/webhooks";
import type { PsaCreds, PsaKind } from "@/server/psa/core";

let ready: Promise<void> | null = null;

export function ensurePsa(db: D1Database): Promise<void> {
  ready ??= (async () => {
    await db.batch([
      db.prepare(
        `CREATE TABLE IF NOT EXISTS psa_connections (
           partner_id TEXT PRIMARY KEY, kind TEXT NOT NULL, base_url TEXT NOT NULL, account TEXT NOT NULL,
           creds TEXT NOT NULL, creds_last4 TEXT NOT NULL, product_identifier TEXT,
           enabled INTEGER NOT NULL DEFAULT 1, tickets_enabled INTEGER NOT NULL DEFAULT 0,
           ticket_board_id TEXT, ticket_board_name TEXT, ticket_priority_id TEXT, ticket_priority_name TEXT,
           close_on_complete INTEGER NOT NULL DEFAULT 1,
           created_by TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
           last_test_at INTEGER, last_error TEXT, last_error_at INTEGER,
           last_sync_at INTEGER, last_sync_day TEXT, last_sync_summary TEXT, sync_lock_until INTEGER
         )`,
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS psa_mappings (
           id TEXT PRIMARY KEY, partner_id TEXT NOT NULL, org_id TEXT NOT NULL,
           company_id TEXT NOT NULL, company_name TEXT, agreement_id TEXT NOT NULL, agreement_name TEXT,
           line_id TEXT NOT NULL, line_name TEXT,
           last_qty INTEGER, last_synced_at INTEGER, broken_at INTEGER, broken_reason TEXT,
           created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE (partner_id, org_id)
         )`,
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS psa_sync_log (
           id TEXT PRIMARY KEY, partner_id TEXT NOT NULL, run_id TEXT NOT NULL, trigger TEXT NOT NULL, org_id TEXT,
           org_name TEXT, at INTEGER NOT NULL, old_qty INTEGER, new_qty INTEGER, outcome TEXT NOT NULL,
           http_status INTEGER, message TEXT
         )`,
      ),
      db.prepare("CREATE INDEX IF NOT EXISTS psa_sync_log_partner ON psa_sync_log (partner_id, at)"),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS psa_tickets (
           id TEXT PRIMARY KEY, partner_id TEXT NOT NULL, org_id TEXT NOT NULL, due_at TEXT NOT NULL,
           psa_ticket_id TEXT, state TEXT NOT NULL, unfinished INTEGER, notes INTEGER NOT NULL DEFAULT 0,
           last_error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_note_at INTEGER,
           UNIQUE (partner_id, org_id, due_at)
         )`,
      ),
      db.prepare("CREATE INDEX IF NOT EXISTS psa_tickets_org ON psa_tickets (org_id, state)"),
    ]);
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

/* ------------------------------------------------------------------ credentials at rest */

export class PsaKeyMissing extends Error {
  constructor() {
    super(
      "Billing sync isn't switched on for this Dry Run Cyber account yet: credentials can only be stored encrypted, and the encryption key isn't set. Nothing was saved. Contact support@dryruncyber.com and we'll turn it on.",
    );
  }
}

export async function sealCreds(env: Env, creds: PsaCreds): Promise<string> {
  if (!(await aesKey(env))) throw new PsaKeyMissing();
  const sealed = await seal(env, JSON.stringify(creds));
  // seal() falls back to plaintext without a key; PSA credentials never do.
  if (!sealed.startsWith("enc1:")) throw new PsaKeyMissing();
  return sealed;
}

export async function openCreds<T extends PsaCreds>(env: Env, stored: string): Promise<T | null> {
  if (!stored.startsWith("enc1:")) return null;
  const raw = await unseal(env, stored);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ connections */

export type ConnectionRow = {
  partner_id: string;
  kind: PsaKind;
  base_url: string;
  account: string;
  creds: string;
  creds_last4: string;
  product_identifier: string | null;
  enabled: number;
  tickets_enabled: number;
  ticket_board_id: string | null;
  ticket_board_name: string | null;
  ticket_priority_id: string | null;
  ticket_priority_name: string | null;
  close_on_complete: number;
  created_by: string | null;
  created_at: number;
  updated_at: number;
  last_test_at: number | null;
  last_error: string | null;
  last_error_at: number | null;
  last_sync_at: number | null;
  last_sync_day: string | null;
  last_sync_summary: string | null;
  sync_lock_until: number | null;
};

/** What the portal may see of a connection. No credentials, sealed or otherwise. */
export type ConnectionView = {
  kind: PsaKind;
  host: string;
  account: string;
  secretLast4: string;
  productIdentifier: string | null;
  enabled: boolean;
  tickets: { enabled: boolean; boardId: string | null; boardName: string | null; priorityId: string | null; priorityName: string | null; closeOnComplete: boolean };
  connectedAt: number;
  lastTestAt: number | null;
  lastError: string | null;
  lastErrorAt: number | null;
  lastSyncAt: number | null;
  lastSyncSummary: string | null;
};

export function connectionView(r: ConnectionRow): ConnectionView {
  let host = r.base_url;
  try {
    host = new URL(r.base_url).host;
  } catch {
    /* keep */
  }
  return {
    kind: r.kind,
    host,
    account: r.account,
    secretLast4: r.creds_last4,
    productIdentifier: r.product_identifier,
    enabled: !!r.enabled,
    tickets: {
      enabled: !!r.tickets_enabled,
      boardId: r.ticket_board_id,
      boardName: r.ticket_board_name,
      priorityId: r.ticket_priority_id,
      priorityName: r.ticket_priority_name,
      closeOnComplete: !!r.close_on_complete,
    },
    connectedAt: r.created_at,
    lastTestAt: r.last_test_at,
    lastError: r.last_error,
    lastErrorAt: r.last_error_at,
    lastSyncAt: r.last_sync_at,
    lastSyncSummary: r.last_sync_summary,
  };
}

export async function getConnection(db: D1Database, partnerId: string): Promise<ConnectionRow | null> {
  await ensurePsa(db);
  return db.prepare("SELECT * FROM psa_connections WHERE partner_id = ?").bind(partnerId).first<ConnectionRow>();
}

/** Saves (or replaces) a partner's connection. Switching PSA drops the old mappings: their ids mean nothing in the new one. */
export async function saveConnection(
  db: D1Database,
  partnerId: string,
  c: { kind: PsaKind; baseUrl: string; account: string; sealed: string; last4: string; productIdentifier: string | null; userId: string },
): Promise<{ replacedKind: PsaKind | null }> {
  await ensurePsa(db);
  const prev = await getConnection(db, partnerId);
  const now = Date.now();
  const stmts = [
    db
      .prepare(
        `INSERT INTO psa_connections (partner_id, kind, base_url, account, creds, creds_last4, product_identifier, created_by, created_at, updated_at, last_test_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (partner_id) DO UPDATE SET kind = excluded.kind, base_url = excluded.base_url, account = excluded.account,
           creds = excluded.creds, creds_last4 = excluded.creds_last4, product_identifier = excluded.product_identifier,
           updated_at = excluded.updated_at, last_test_at = excluded.last_test_at, last_error = NULL, last_error_at = NULL, enabled = 1`,
      )
      .bind(partnerId, c.kind, c.baseUrl, c.account, c.sealed, c.last4, c.productIdentifier, c.userId, now, now, now),
  ];
  if (prev && prev.kind !== c.kind) {
    stmts.push(db.prepare("DELETE FROM psa_mappings WHERE partner_id = ?").bind(partnerId));
    stmts.push(db.prepare("UPDATE psa_connections SET tickets_enabled = 0, ticket_board_id = NULL, ticket_board_name = NULL, ticket_priority_id = NULL, ticket_priority_name = NULL WHERE partner_id = ?").bind(partnerId));
  }
  await db.batch(stmts);
  return { replacedKind: prev && prev.kind !== c.kind ? prev.kind : null };
}

/** Disconnect: the credentials and mappings go; the sync log and ticket history stay (they're a record). */
export async function deleteConnection(db: D1Database, partnerId: string): Promise<boolean> {
  await ensurePsa(db);
  const res = await db.prepare("DELETE FROM psa_connections WHERE partner_id = ?").bind(partnerId).run();
  await db.prepare("DELETE FROM psa_mappings WHERE partner_id = ?").bind(partnerId).run();
  return !!res.meta?.changes;
}

export async function updateSettings(
  db: D1Database,
  partnerId: string,
  s: {
    productIdentifier?: string | null;
    enabled?: boolean;
    tickets?: { enabled: boolean; boardId: string | null; boardName: string | null; priorityId: string | null; priorityName: string | null; closeOnComplete: boolean };
  },
): Promise<boolean> {
  await ensurePsa(db);
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (s.productIdentifier !== undefined) {
    sets.push("product_identifier = ?");
    vals.push(s.productIdentifier);
  }
  if (s.enabled !== undefined) {
    sets.push("enabled = ?");
    vals.push(s.enabled ? 1 : 0);
  }
  if (s.tickets) {
    sets.push("tickets_enabled = ?", "ticket_board_id = ?", "ticket_board_name = ?", "ticket_priority_id = ?", "ticket_priority_name = ?", "close_on_complete = ?");
    vals.push(s.tickets.enabled ? 1 : 0, s.tickets.boardId, s.tickets.boardName, s.tickets.priorityId, s.tickets.priorityName, s.tickets.closeOnComplete ? 1 : 0);
  }
  if (!sets.length) return false;
  sets.push("updated_at = ?");
  vals.push(Date.now());
  const res = await db.prepare(`UPDATE psa_connections SET ${sets.join(", ")} WHERE partner_id = ?`).bind(...vals, partnerId).run();
  return !!res.meta?.changes;
}

export async function noteConnectionError(db: D1Database, partnerId: string, message: string | null) {
  await db
    .prepare("UPDATE psa_connections SET last_error = ?, last_error_at = ? WHERE partner_id = ?")
    .bind(message, message ? Date.now() : null, partnerId)
    .run();
}

/* ------------------------------------------------------------------ mappings */

export type MappingRow = {
  id: string;
  partner_id: string;
  org_id: string;
  company_id: string;
  company_name: string | null;
  agreement_id: string;
  agreement_name: string | null;
  line_id: string;
  line_name: string | null;
  last_qty: number | null;
  last_synced_at: number | null;
  broken_at: number | null;
  broken_reason: string | null;
};

export async function listMappings(db: D1Database, partnerId: string): Promise<(MappingRow & { org_name: string })[]> {
  await ensurePsa(db);
  // The join on orgs.partner_id keeps a mapping from ever pointing at someone else's client.
  const { results } = await db
    .prepare(
      `SELECT m.*, o.name AS org_name FROM psa_mappings m JOIN orgs o ON o.id = m.org_id AND o.partner_id = m.partner_id
        WHERE m.partner_id = ? ORDER BY o.name`,
    )
    .bind(partnerId)
    .all<MappingRow & { org_name: string }>();
  return results;
}

export async function getMapping(db: D1Database, partnerId: string, orgId: string): Promise<MappingRow | null> {
  await ensurePsa(db);
  return db
    .prepare("SELECT m.* FROM psa_mappings m JOIN orgs o ON o.id = m.org_id AND o.partner_id = m.partner_id WHERE m.partner_id = ? AND m.org_id = ?")
    .bind(partnerId, orgId)
    .first<MappingRow>();
}

const label = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 160) : null) || null;
const ident = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");

export async function saveMapping(
  db: D1Database,
  partnerId: string,
  orgId: string,
  m: { companyId: unknown; companyName?: unknown; agreementId: unknown; agreementName?: unknown; lineId: unknown; lineName?: unknown },
): Promise<MappingRow> {
  await ensurePsa(db);
  const org = await db.prepare("SELECT id FROM orgs WHERE id = ? AND partner_id = ?").bind(orgId, partnerId).first<{ id: string }>();
  if (!org) throw new Error("That client isn't one of yours.");
  const companyId = ident(m.companyId);
  const agreementId = ident(m.agreementId);
  const lineId = ident(m.lineId);
  for (const [v, what] of [
    [companyId, "company"],
    [agreementId, "agreement"],
    [lineId, "line"],
  ] as const)
    if (!/^\d{1,18}$/.test(v)) throw new Error(`Pick the PSA ${what} from the list.`);
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO psa_mappings (id, partner_id, org_id, company_id, company_name, agreement_id, agreement_name, line_id, line_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (partner_id, org_id) DO UPDATE SET company_id = excluded.company_id, company_name = excluded.company_name,
         agreement_id = excluded.agreement_id, agreement_name = excluded.agreement_name, line_id = excluded.line_id, line_name = excluded.line_name,
         updated_at = excluded.updated_at, broken_at = NULL, broken_reason = NULL, last_qty = NULL`,
    )
    .bind(newId("pm_"), partnerId, orgId, companyId, label(m.companyName), agreementId, label(m.agreementName), lineId, label(m.lineName), now, now)
    .run();
  return (await getMapping(db, partnerId, orgId))!;
}

export async function deleteMapping(db: D1Database, partnerId: string, orgId: string): Promise<boolean> {
  await ensurePsa(db);
  const res = await db.prepare("DELETE FROM psa_mappings WHERE partner_id = ? AND org_id = ?").bind(partnerId, orgId).run();
  return !!res.meta?.changes;
}

export async function markBroken(db: D1Database, mappingId: string, reason: string | null) {
  await db
    .prepare("UPDATE psa_mappings SET broken_at = ?, broken_reason = ? WHERE id = ?")
    .bind(reason ? Date.now() : null, reason, mappingId)
    .run();
}

/* ------------------------------------------------------------------ sync log */

export type LogRow = {
  id: string;
  run_id: string;
  trigger: string;
  org_id: string | null;
  org_name: string | null;
  at: number;
  old_qty: number | null;
  new_qty: number | null;
  outcome: "updated" | "unchanged" | "error" | "skipped";
  http_status: number | null;
  message: string | null;
};

export async function logSync(db: D1Database, partnerId: string, rows: Omit<LogRow, "id">[]) {
  if (!rows.length) return;
  await db.batch(
    rows.map((r) =>
      db
        .prepare("INSERT INTO psa_sync_log (id, partner_id, run_id, trigger, org_id, org_name, at, old_qty, new_qty, outcome, http_status, message) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(newId("psl_"), partnerId, r.run_id, r.trigger, r.org_id, r.org_name, r.at, r.old_qty, r.new_qty, r.outcome, r.http_status, r.message),
    ),
  );
}

export async function recentLog(db: D1Database, partnerId: string, limit = 100): Promise<LogRow[]> {
  await ensurePsa(db);
  const { results } = await db.prepare("SELECT * FROM psa_sync_log WHERE partner_id = ? ORDER BY at DESC, id LIMIT ?").bind(partnerId, limit).all<LogRow>();
  return results;
}

/** The log keeps 90 days. */
export async function pruneLog(db: D1Database, now = Date.now()) {
  await ensurePsa(db);
  await db.prepare("DELETE FROM psa_sync_log WHERE at < ?").bind(now - 90 * 86_400_000).run();
}

/* ------------------------------------------------------------------ tickets */

export type TicketRow = {
  id: string;
  partner_id: string;
  org_id: string;
  due_at: string;
  psa_ticket_id: string | null;
  state: "open" | "closing" | "closed" | "completed_noted" | "error";
  unfinished: number | null;
  notes: number;
  last_error: string | null;
  created_at: number;
  updated_at: number;
  last_note_at: number | null;
};

export async function recentTickets(db: D1Database, partnerId: string, limit = 50) {
  await ensurePsa(db);
  const { results } = await db
    .prepare(
      `SELECT t.*, o.name AS org_name FROM psa_tickets t JOIN orgs o ON o.id = t.org_id AND o.partner_id = t.partner_id
        WHERE t.partner_id = ? ORDER BY t.updated_at DESC LIMIT ?`,
    )
    .bind(partnerId, limit)
    .all<TicketRow & { org_name: string }>();
  return results;
}
