// Tables for the public API: keys, webhook endpoints, the delivery outbox, rate-limit counters and one-time event
// marks. Created on first use (like audit.ts), so no migration step is needed.
import type { D1Database } from "@/server/env";
import { newId } from "@/server/crypto";
import {
  generateApiKey,
  hashApiKey,
  isWellFormedKey,
  parseScopes,
  rateWindow,
  RATE_LIMIT,
  timingSafeEqual,
  type Principal,
  type Scope,
} from "@/server/api/core";
import { pseudonymizer, type Pseudonymizer } from "@/server/api/pseudonym";
import { newSalt } from "@/server/oauth/core";

let ready: Promise<void> | null = null;

export function ensureApi(db: D1Database): Promise<void> {
  ready ??= (async () => {
    await db.batch([
      db.prepare(
        `CREATE TABLE IF NOT EXISTS api_keys (
           id TEXT PRIMARY KEY, owner_kind TEXT NOT NULL CHECK (owner_kind IN ('partner', 'org')), owner_id TEXT NOT NULL,
           name TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, last4 TEXT NOT NULL, scopes TEXT NOT NULL,
           created_by TEXT, created_by_email TEXT, created_at INTEGER NOT NULL, last_used_at INTEGER,
           revoked_at INTEGER, revoked_by TEXT
         )`,
      ),
      db.prepare("CREATE INDEX IF NOT EXISTS api_keys_owner ON api_keys (owner_kind, owner_id)"),
      db.prepare(
        "CREATE TABLE IF NOT EXISTS api_rate (key_id TEXT NOT NULL, win INTEGER NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (key_id, win))",
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS webhook_endpoints (
           id TEXT PRIMARY KEY, owner_kind TEXT NOT NULL CHECK (owner_kind IN ('partner', 'org')), owner_id TEXT NOT NULL,
           url TEXT NOT NULL, events TEXT NOT NULL, secret TEXT NOT NULL, secret_last4 TEXT NOT NULL,
           active INTEGER NOT NULL DEFAULT 1, created_by TEXT, created_at INTEGER NOT NULL,
           last_status INTEGER, last_error TEXT, last_attempt_at INTEGER, last_success_at INTEGER, failures INTEGER NOT NULL DEFAULT 0
         )`,
      ),
      db.prepare("CREATE INDEX IF NOT EXISTS webhook_endpoints_owner ON webhook_endpoints (owner_kind, owner_id)"),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS webhook_deliveries (
           id TEXT PRIMARY KEY, endpoint_id TEXT NOT NULL, event_id TEXT NOT NULL, event_type TEXT NOT NULL,
           org_id TEXT, payload TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
           next_attempt_at INTEGER, last_status INTEGER, last_error TEXT, created_at INTEGER NOT NULL, delivered_at INTEGER
         )`,
      ),
      db.prepare("CREATE INDEX IF NOT EXISTS webhook_deliveries_due ON webhook_deliveries (status, next_attempt_at)"),
      db.prepare("CREATE INDEX IF NOT EXISTS webhook_deliveries_endpoint ON webhook_deliveries (endpoint_id, created_at)"),
      // Events that must fire once per occurrence (a client going overdue for a given due date, finishing, ...).
      db.prepare("CREATE TABLE IF NOT EXISTS webhook_marks (kind TEXT NOT NULL, subject TEXT NOT NULL, mark TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (kind, subject))"),
      db.prepare("CREATE TABLE IF NOT EXISTS api_state (k TEXT PRIMARY KEY, v INTEGER NOT NULL)"),
    ]);
    // "Hide names" (src/server/api/pseudonym.ts): added after the table first shipped, so added to existing tables here.
    await db.prepare("ALTER TABLE api_keys ADD COLUMN hide_names INTEGER NOT NULL DEFAULT 0").run().catch(() => {});
    await db.prepare("ALTER TABLE api_keys ADD COLUMN pseudonym_salt TEXT").run().catch(() => {});
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

/* ------------------------------------------------------------------ keys */

export type KeyRow = {
  id: string;
  owner_kind: "partner" | "org";
  owner_id: string;
  name: string;
  last4: string;
  scopes: string;
  created_by: string | null;
  created_by_email: string | null;
  created_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
  hide_names?: number | null;
};

export type ApiKeyView = {
  id: string;
  name: string;
  last4: string;
  scopes: Scope[];
  createdBy: string | null;
  createdAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
  hideNames: boolean;
};

const view = (r: KeyRow): ApiKeyView => ({
  id: r.id,
  name: r.name,
  last4: r.last4,
  scopes: parseScopes(r.scopes),
  createdBy: r.created_by_email,
  createdAt: r.created_at,
  lastUsedAt: r.last_used_at,
  revokedAt: r.revoked_at,
  hideNames: !!r.hide_names,
});

export const MAX_ACTIVE_KEYS = 20;

/** Creates a key. The raw key is returned this once; only its hash and last four characters are stored. */
export async function createKey(
  db: D1Database,
  owner: Principal,
  input: { name: string; scopes: Scope[]; userId: string; email: string; hideNames?: boolean },
): Promise<{ key: string; view: ApiKeyView }> {
  await ensureApi(db);
  const active = await db
    .prepare("SELECT COUNT(*) AS n FROM api_keys WHERE owner_kind = ? AND owner_id = ? AND revoked_at IS NULL")
    .bind(owner.kind, owner.id)
    .first<{ n: number }>();
  if ((active?.n ?? 0) >= MAX_ACTIVE_KEYS) throw new Error(`You can have up to ${MAX_ACTIVE_KEYS} active keys. Revoke one you no longer use first.`);
  const { key, last4 } = generateApiKey();
  const row: KeyRow = {
    id: newId("key_"),
    owner_kind: owner.kind,
    owner_id: owner.id,
    name: input.name,
    last4,
    scopes: JSON.stringify(input.scopes),
    created_by: input.userId,
    created_by_email: input.email,
    created_at: Date.now(),
    last_used_at: null,
    revoked_at: null,
    hide_names: input.hideNames ? 1 : 0,
  };
  await db
    .prepare(
      "INSERT INTO api_keys (id, owner_kind, owner_id, name, key_hash, last4, scopes, created_by, created_by_email, created_at, hide_names, pseudonym_salt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(row.id, row.owner_kind, row.owner_id, row.name, await hashApiKey(key), last4, row.scopes, row.created_by, row.created_by_email, row.created_at, row.hide_names, newSalt())
    .run();
  return { key, view: view(row) };
}

export async function listKeys(db: D1Database, owner: Principal): Promise<ApiKeyView[]> {
  await ensureApi(db);
  const { results } = await db
    .prepare(
      "SELECT id, owner_kind, owner_id, name, last4, scopes, created_by, created_by_email, created_at, last_used_at, revoked_at, hide_names FROM api_keys WHERE owner_kind = ? AND owner_id = ? ORDER BY revoked_at IS NOT NULL, created_at DESC LIMIT 100",
    )
    .bind(owner.kind, owner.id)
    .all<KeyRow>();
  return results.map(view);
}

/** Revokes a key of this owner. True if it was active. Revocation takes effect on the next request. */
export async function revokeKey(db: D1Database, owner: Principal, keyId: string, userId: string): Promise<boolean> {
  await ensureApi(db);
  const res = await db
    .prepare("UPDATE api_keys SET revoked_at = ?, revoked_by = ? WHERE id = ? AND owner_kind = ? AND owner_id = ? AND revoked_at IS NULL")
    .bind(Date.now(), userId, keyId, owner.kind, owner.id)
    .run();
  return !!res.meta?.changes;
}

/** Turns "hide names" on or off for an active key of this owner. True if the key was found. */
export async function setKeyHideNames(db: D1Database, owner: Principal, keyId: string, hide: boolean): Promise<boolean> {
  await ensureApi(db);
  const res = await db
    .prepare("UPDATE api_keys SET hide_names = ?, pseudonym_salt = COALESCE(pseudonym_salt, ?) WHERE id = ? AND owner_kind = ? AND owner_id = ? AND revoked_at IS NULL")
    .bind(hide ? 1 : 0, newSalt(), keyId, owner.kind, owner.id)
    .run();
  return !!res.meta?.changes;
}

/**
 * A credential that reads the API or MCP: an API key, or an OAuth grant to an AI assistant (src/server/oauth). Both
 * carry an owner (tenant), scopes, and the "hide names" setting with the salt its pseudonyms come from. `via` is
 * set for OAuth: which assistant and which person connected it, for the audit log.
 */
export type AuthedKey = {
  id: string;
  name: string;
  last4: string;
  scopes: Scope[];
  owner: Principal;
  createdAt: number;
  lastUsedAt: number | null;
  hideNames: boolean;
  pseudonymSalt: string | null;
  via?: { kind: "oauth"; clientId: string; clientName: string; userId: string; email: string };
};

/** The pseudonymizer for a credential with "hide names" on, else null. */
export function hiderFor(key: AuthedKey): Pseudonymizer | null {
  return key.hideNames ? pseudonymizer(key.pseudonymSalt ?? `missing-salt:${key.id}`) : null;
}

/** Looks a presented key up by its hash. Null for anything malformed, unknown or revoked. */
export async function authenticateKey(db: D1Database, presented: string): Promise<AuthedKey | null> {
  if (!isWellFormedKey(presented)) return null;
  await ensureApi(db);
  const hash = await hashApiKey(presented);
  const row = await db
    .prepare(
      "SELECT id, owner_kind, owner_id, name, key_hash, last4, scopes, created_at, last_used_at, revoked_at, hide_names, pseudonym_salt FROM api_keys WHERE key_hash = ?",
    )
    .bind(hash)
    .first<KeyRow & { key_hash: string; pseudonym_salt: string | null }>();
  // The lookup is by hash; compare again in constant time so nothing depends on how the index matched.
  if (!row || !timingSafeEqual(row.key_hash, hash) || row.revoked_at) return null;
  const now = Date.now();
  // Last used, at most once a minute per key (keeps writes down).
  if (!row.last_used_at || now - row.last_used_at > 60_000)
    await db.prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").bind(now, row.id).run();
  return {
    id: row.id,
    name: row.name,
    last4: row.last4,
    scopes: parseScopes(row.scopes),
    owner: { kind: row.owner_kind, id: row.owner_id },
    createdAt: row.created_at,
    lastUsedAt: now,
    hideNames: !!row.hide_names,
    pseudonymSalt: row.pseudonym_salt,
  };
}

/** Counts this request against the key's fixed one-minute window. */
export async function rateLimit(db: D1Database, keyId: string, now = Date.now(), limit: number = RATE_LIMIT.requests) {
  const { window, resetAt } = rateWindow(now);
  const row = await db
    .prepare("INSERT INTO api_rate (key_id, win, count) VALUES (?, ?, 1) ON CONFLICT (key_id, win) DO UPDATE SET count = count + 1 RETURNING count")
    .bind(keyId, window)
    .first<{ count: number }>();
  const count = row?.count ?? 1;
  // Now and then, drop old windows.
  if (count === 1 && Math.random() < 0.05) await db.prepare("DELETE FROM api_rate WHERE win < ?").bind(window - 5).run();
  return { allowed: count <= limit, limit, remaining: Math.max(0, limit - count), resetAt };
}
