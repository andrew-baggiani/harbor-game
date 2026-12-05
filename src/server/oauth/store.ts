// OAuth for AI assistants: clients, pending authorization requests, codes, grants and tokens in D1. Tables are created
// on first use (like the API's). Every code and token is stored only as a SHA-256 hash; nothing here logs a secret.
//
// A grant is one connection: one assistant (client), one person who approved it, one workspace (an MSP or a direct
// customer org) with read scope, and its "hide names" setting. Refresh tokens rotate on every use; presenting a
// refresh token that was already used revokes the whole grant (reuse detection), as does a reused authorization code.
import type { D1Database, Env } from "@/server/env";
import { newId } from "@/server/crypto";
import type { Principal, Scope } from "@/server/api/core";
import { isPrivateAddress, parseScopes, timingSafeEqual } from "@/server/api/core";
import type { AuthedKey } from "@/server/api/store";
import {
  TTL,
  checkCimdDocument,
  checkRegistration,
  cimdCacheMs,
  hashCredential,
  isCimdUrl,
  isCredential,
  newCredential,
  newSalt,
  type AuthMethod,
  type ClientMetadata,
} from "@/server/oauth/core";

let ready: Promise<void> | null = null;

export function ensureOAuth(db: D1Database): Promise<void> {
  ready ??= (async () => {
    await db.batch([
      db.prepare(
        `CREATE TABLE IF NOT EXISTS oauth_clients (
           id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('dcr', 'cimd')), name TEXT NOT NULL, client_uri TEXT,
           redirect_uris TEXT NOT NULL, auth_method TEXT NOT NULL, secret_hash TEXT, grant_types TEXT NOT NULL,
           created_at INTEGER NOT NULL, fetched_at INTEGER, expires_at INTEGER, ip_hash TEXT
         )`,
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS oauth_requests (
           id_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, redirect_uri TEXT NOT NULL, state TEXT, code_challenge TEXT NOT NULL,
           scopes TEXT NOT NULL, resource TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
         )`,
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS oauth_grants (
           id TEXT PRIMARY KEY, client_id TEXT NOT NULL, client_name TEXT NOT NULL, owner_kind TEXT NOT NULL CHECK (owner_kind IN ('partner', 'org')),
           owner_id TEXT NOT NULL, user_id TEXT NOT NULL, user_email TEXT NOT NULL, scopes TEXT NOT NULL, resource TEXT NOT NULL,
           hide_names INTEGER NOT NULL DEFAULT 0, pseudonym_salt TEXT NOT NULL, redirect_host TEXT,
           created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, last_used_at INTEGER, revoked_at INTEGER, revoked_by TEXT, revoked_reason TEXT
         )`,
      ),
      db.prepare("CREATE INDEX IF NOT EXISTS oauth_grants_owner ON oauth_grants (owner_kind, owner_id)"),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS oauth_codes (
           code_hash TEXT PRIMARY KEY, grant_id TEXT NOT NULL, client_id TEXT NOT NULL, redirect_uri TEXT NOT NULL,
           code_challenge TEXT NOT NULL, resource TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER
         )`,
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS oauth_tokens (
           token_hash TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh')), grant_id TEXT NOT NULL,
           scopes TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER, revoked_at INTEGER
         )`,
      ),
      db.prepare("CREATE INDEX IF NOT EXISTS oauth_tokens_grant ON oauth_tokens (grant_id)"),
    ]);
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

/** Tests only: forget that the tables exist (each test uses a fresh in-memory database). */
export function forgetTablesForTests() {
  ready = null;
}

/** Drop expired rows now and then (requests, codes, tokens; grants stay for the record). */
async function prune(db: D1Database, now: number) {
  if (Math.random() > 0.05) return;
  await db.batch([
    db.prepare("DELETE FROM oauth_requests WHERE expires_at < ?").bind(now),
    db.prepare("DELETE FROM oauth_codes WHERE expires_at < ?").bind(now - 86_400_000),
    db.prepare("DELETE FROM oauth_tokens WHERE expires_at < ?").bind(now - 86_400_000),
    // Registered clients that never got a connection within a day.
    db.prepare("DELETE FROM oauth_clients WHERE kind = 'dcr' AND created_at < ? AND id NOT IN (SELECT client_id FROM oauth_grants)").bind(now - 86_400_000),
  ]);
}

/* ------------------------------------------------------------------ clients */

export type OAuthClient = {
  id: string;
  kind: "dcr" | "cimd";
  name: string;
  clientUri: string | null;
  redirectUris: string[];
  authMethod: AuthMethod;
  secretHash: string | null;
  grantTypes: string[];
};

type ClientRow = {
  id: string;
  kind: "dcr" | "cimd";
  name: string;
  client_uri: string | null;
  redirect_uris: string;
  auth_method: AuthMethod;
  secret_hash: string | null;
  grant_types: string;
  expires_at: number | null;
};

const toClient = (r: ClientRow): OAuthClient => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  clientUri: r.client_uri,
  redirectUris: JSON.parse(r.redirect_uris) as string[],
  authMethod: r.auth_method,
  secretHash: r.secret_hash,
  grantTypes: JSON.parse(r.grant_types) as string[],
});

/** Dynamic Client Registration (RFC 7591). Returns the client and, for confidential clients, the secret (once). */
export async function registerClient(
  db: D1Database,
  body: unknown,
  ipHash: string | null,
): Promise<{ ok: true; client: OAuthClient; secret: string | null; meta: ClientMetadata; issuedAt: number } | { ok: false; error: string; reason: string }> {
  await ensureOAuth(db);
  const check = checkRegistration(body);
  if (!check.ok) return { ok: false, error: check.error, reason: check.reason };
  const m = check.value;
  const id = newCredential("client");
  const secret = m.token_endpoint_auth_method === "none" ? null : newCredential("secret");
  const now = Date.now();
  await db
    .prepare(
      "INSERT INTO oauth_clients (id, kind, name, client_uri, redirect_uris, auth_method, secret_hash, grant_types, created_at, ip_hash) VALUES (?, 'dcr', ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(id, m.client_name, m.client_uri, JSON.stringify(m.redirect_uris), m.token_endpoint_auth_method, secret ? await hashCredential(secret) : null, JSON.stringify(m.grant_types), now, ipHash)
    .run();
  await prune(db, now);
  return {
    ok: true,
    client: { id, kind: "dcr", name: m.client_name, clientUri: m.client_uri, redirectUris: m.redirect_uris, authMethod: m.token_endpoint_auth_method, secretHash: null, grantTypes: m.grant_types },
    secret,
    meta: m,
    issuedAt: now,
  };
}

/** Local development only (wrangler dev --var DRC_DEV_LOCAL_OAUTH:1): a metadata document on http://127.0.0.1. */
const devLocal = (env: Env) => env.DRC_DEV_LOCAL_OAUTH === "1";

/** Does the host resolve to a private address? DNS-over-HTTPS; if DNS can't be asked, Workers can't reach private networks anyway. */
async function resolvesPrivate(host: string): Promise<boolean> {
  for (const type of ["A", "AAAA"]) {
    try {
      const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(3000) });
      if (!res.ok) continue;
      const body = (await res.json()) as { Answer?: { type: number; data: string }[] };
      for (const a of body.Answer ?? []) if ((a.type === 1 || a.type === 28) && isPrivateAddress(a.data)) return true;
    } catch {
      /* see above */
    }
  }
  return false;
}

const MAX_DOC = 8 * 1024;

/**
 * Fetch and validate a Client ID Metadata Document: public https only (checked before and, through DNS, at fetch
 * time), no redirects, 5 seconds, 8 KB, JSON whose client_id is exactly the URL. Cached within TTL bounds.
 */
async function fetchCimd(env: Env, url: string): Promise<{ ok: true; meta: ClientMetadata; cacheMs: number } | { ok: false; reason: string }> {
  const local = devLocal(env) && url.startsWith("http://127.0.0.1:");
  if (!local && (await resolvesPrivate(new URL(url).hostname))) return { ok: false, reason: "The client's metadata host resolves to a private address." };
  let res: Response;
  try {
    res = await fetch(url, { redirect: "manual", headers: { accept: "application/json", "user-agent": "DryRunCyber-OAuth/1.0 (+https://dryruncyber.com/developers)" }, signal: AbortSignal.timeout(5000) });
  } catch {
    return { ok: false, reason: "Couldn't fetch the client's metadata document." };
  }
  if (res.status !== 200) return { ok: false, reason: `The client's metadata document answered ${res.status}.` };
  const reader = res.body?.getReader();
  if (!reader) return { ok: false, reason: "The client's metadata document was empty." };
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_DOC) {
      await reader.cancel().catch(() => {});
      return { ok: false, reason: "The client's metadata document is too large." };
    }
    chunks.push(value);
  }
  let doc: unknown;
  try {
    const buf = new Uint8Array(size);
    let o = 0;
    for (const c of chunks) {
      buf.set(c, o);
      o += c.length;
    }
    doc = JSON.parse(new TextDecoder().decode(buf));
  } catch {
    return { ok: false, reason: "The client's metadata document isn't JSON." };
  }
  const check = checkCimdDocument(url, doc);
  if (!check.ok) return { ok: false, reason: check.reason };
  return { ok: true, meta: check.value, cacheMs: cimdCacheMs(res.headers.get("cache-control")) };
}

/**
 * The client for a client_id: a registered (DCR) client, or a Client ID Metadata Document URL, fetched and cached.
 * Null (with a reason) when there is no such client or its document doesn't validate.
 */
export async function findClient(db: D1Database, env: Env, clientId: unknown, opts: { refresh?: boolean } = { refresh: true }): Promise<{ client: OAuthClient } | { client: null; reason: string }> {
  await ensureOAuth(db);
  if (typeof clientId !== "string" || !clientId) return { client: null, reason: "client_id is missing." };
  if (isCredential("client", clientId)) {
    const row = await db.prepare("SELECT * FROM oauth_clients WHERE id = ? AND kind = 'dcr'").bind(clientId).first<ClientRow>();
    return row ? { client: toClient(row) } : { client: null, reason: "That client isn't registered here. Remove the connection in your assistant and add it again." };
  }
  if (!isCimdUrl(clientId, { allowLocalHttp: devLocal(env) })) return { client: null, reason: "client_id isn't a registered client or a valid client metadata URL." };
  const now = Date.now();
  const cached = await db.prepare("SELECT * FROM oauth_clients WHERE id = ? AND kind = 'cimd'").bind(clientId).first<ClientRow>();
  if (cached && (!opts.refresh || (cached.expires_at ?? 0) > now)) return { client: toClient(cached) };
  if (!opts.refresh) return { client: null, reason: "Unknown client." };
  const got = await fetchCimd(env, clientId);
  if (!got.ok) return { client: null, reason: got.reason };
  const m = got.meta;
  await db
    .prepare(
      `INSERT INTO oauth_clients (id, kind, name, client_uri, redirect_uris, auth_method, secret_hash, grant_types, created_at, fetched_at, expires_at)
       VALUES (?, 'cimd', ?, ?, ?, 'none', NULL, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, client_uri = excluded.client_uri, redirect_uris = excluded.redirect_uris,
         grant_types = excluded.grant_types, fetched_at = excluded.fetched_at, expires_at = excluded.expires_at`,
    )
    .bind(clientId, m.client_name, m.client_uri, JSON.stringify(m.redirect_uris), JSON.stringify(m.grant_types), now, now, now + got.cacheMs)
    .run();
  return { client: { id: clientId, kind: "cimd", name: m.client_name, clientUri: m.client_uri, redirectUris: m.redirect_uris, authMethod: "none", secretHash: null, grantTypes: m.grant_types } };
}

/** Client authentication at the token and revocation endpoints. Public clients send no secret; confidential ones must. */
export async function clientAuthenticates(client: OAuthClient, secret: string | null): Promise<boolean> {
  if (client.authMethod === "none") return secret === null;
  if (!client.secretHash || !secret || !isCredential("secret", secret)) return false;
  return timingSafeEqual(await hashCredential(secret), client.secretHash);
}

/* ------------------------------------------------------------------ pending authorization requests */

export type PendingRequest = { clientId: string; redirectUri: string; state: string | null; codeChallenge: string; scopes: string[]; resource: string; expiresAt: number };

export async function saveRequest(db: D1Database, r: Omit<PendingRequest, "expiresAt">): Promise<string> {
  await ensureOAuth(db);
  const id = newCredential("request");
  const now = Date.now();
  await db
    .prepare("INSERT INTO oauth_requests (id_hash, client_id, redirect_uri, state, code_challenge, scopes, resource, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(await hashCredential(id), r.clientId, r.redirectUri, r.state, r.codeChallenge, JSON.stringify(r.scopes), r.resource, now, now + TTL.request)
    .run();
  await prune(db, now);
  return id;
}

export async function loadRequest(db: D1Database, id: unknown): Promise<PendingRequest | null> {
  if (!isCredential("request", id)) return null;
  await ensureOAuth(db);
  const row = await db
    .prepare("SELECT client_id, redirect_uri, state, code_challenge, scopes, resource, expires_at FROM oauth_requests WHERE id_hash = ?")
    .bind(await hashCredential(id))
    .first<{ client_id: string; redirect_uri: string; state: string | null; code_challenge: string; scopes: string; resource: string; expires_at: number }>();
  if (!row || row.expires_at < Date.now()) return null;
  return { clientId: row.client_id, redirectUri: row.redirect_uri, state: row.state, codeChallenge: row.code_challenge, scopes: JSON.parse(row.scopes), resource: row.resource, expiresAt: row.expires_at };
}

/** A request is decided once: deleting it is the lock. False if someone (another tab) already decided it. */
export async function takeRequest(db: D1Database, id: string): Promise<boolean> {
  const res = await db.prepare("DELETE FROM oauth_requests WHERE id_hash = ?").bind(await hashCredential(id)).run();
  return !!res.meta?.changes;
}

/* ------------------------------------------------------------------ grants, codes, tokens */

export type GrantInput = {
  client: OAuthClient;
  owner: Principal;
  userId: string;
  email: string;
  scopes: string[];
  resource: string;
  hideNames: boolean;
  redirectUri: string;
  codeChallenge: string;
};

/** Creates the grant and its authorization code (returned once). */
export async function createGrant(db: D1Database, g: GrantInput): Promise<{ grantId: string; code: string }> {
  await ensureOAuth(db);
  const grantId = newId("og_");
  const code = newCredential("code");
  const now = Date.now();
  await db.batch([
    db
      .prepare(
        `INSERT INTO oauth_grants (id, client_id, client_name, owner_kind, owner_id, user_id, user_email, scopes, resource, hide_names, pseudonym_salt, redirect_host, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(grantId, g.client.id, g.client.name, g.owner.kind, g.owner.id, g.userId, g.email, JSON.stringify(g.scopes), g.resource, g.hideNames ? 1 : 0, newSalt(), new URL(g.redirectUri).host, now, now + TTL.code),
    db
      .prepare("INSERT INTO oauth_codes (code_hash, grant_id, client_id, redirect_uri, code_challenge, resource, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(await hashCredential(code), grantId, g.client.id, g.redirectUri, g.codeChallenge, g.resource, now + TTL.code),
  ]);
  return { grantId, code };
}

export type GrantRow = {
  id: string;
  client_id: string;
  client_name: string;
  owner_kind: "partner" | "org";
  owner_id: string;
  user_id: string;
  user_email: string;
  scopes: string;
  resource: string;
  hide_names: number;
  pseudonym_salt: string;
  redirect_host: string | null;
  created_at: number;
  expires_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
};

export async function revokeGrant(db: D1Database, grantId: string, by: string, reason: string): Promise<boolean> {
  await ensureOAuth(db);
  const now = Date.now();
  const [g] = await db.batch([
    db.prepare("UPDATE oauth_grants SET revoked_at = ?, revoked_by = ?, revoked_reason = ? WHERE id = ? AND revoked_at IS NULL").bind(now, by, reason, grantId),
    db.prepare("UPDATE oauth_tokens SET revoked_at = ? WHERE grant_id = ? AND revoked_at IS NULL").bind(now, grantId),
  ]);
  return !!g.meta?.changes;
}

export type CodeRow = { grant_id: string; client_id: string; redirect_uri: string; code_challenge: string; resource: string; expires_at: number; used_at: number | null };

/**
 * Redeem an authorization code: single use, enforced by the database (only one UPDATE can flip used_at). A second
 * presentation of a used code revokes the grant it created (RFC 6749 4.1.2), so a stolen code is worth nothing.
 */
export async function redeemCode(db: D1Database, code: unknown): Promise<{ ok: true; row: CodeRow } | { ok: false; reason: "unknown" | "expired" | "reused" }> {
  if (!isCredential("code", code)) return { ok: false, reason: "unknown" };
  await ensureOAuth(db);
  const hash = await hashCredential(code);
  const row = await db.prepare("SELECT grant_id, client_id, redirect_uri, code_challenge, resource, expires_at, used_at FROM oauth_codes WHERE code_hash = ?").bind(hash).first<CodeRow>();
  if (!row) return { ok: false, reason: "unknown" };
  const now = Date.now();
  const res = await db.prepare("UPDATE oauth_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL").bind(now, hash).run();
  if (!res.meta?.changes) {
    await revokeGrant(db, row.grant_id, "system", "authorization code reused");
    return { ok: false, reason: "reused" };
  }
  if (row.expires_at < now) return { ok: false, reason: "expired" };
  return { ok: true, row };
}

export async function grantById(db: D1Database, id: string): Promise<GrantRow | null> {
  await ensureOAuth(db);
  return db.prepare("SELECT * FROM oauth_grants WHERE id = ?").bind(id).first<GrantRow>();
}

/** Issue a new access token and rotated refresh token for a grant, and slide the grant's expiry. */
export async function issueTokens(db: D1Database, grantId: string, scopes: string[]): Promise<{ access: string; refresh: string }> {
  const access = newCredential("access");
  const refresh = newCredential("refresh");
  const now = Date.now();
  await db.batch([
    db.prepare("INSERT INTO oauth_tokens (token_hash, kind, grant_id, scopes, created_at, expires_at) VALUES (?, 'access', ?, ?, ?, ?)").bind(await hashCredential(access), grantId, JSON.stringify(scopes), now, now + TTL.access),
    db.prepare("INSERT INTO oauth_tokens (token_hash, kind, grant_id, scopes, created_at, expires_at) VALUES (?, 'refresh', ?, ?, ?, ?)").bind(await hashCredential(refresh), grantId, JSON.stringify(scopes), now, now + TTL.refresh),
    db.prepare("UPDATE oauth_grants SET expires_at = ? WHERE id = ?").bind(now + TTL.refresh, grantId),
  ]);
  return { access, refresh };
}

type TokenRow = { token_hash: string; kind: "access" | "refresh"; grant_id: string; scopes: string; expires_at: number; used_at: number | null; revoked_at: number | null };

/**
 * Use a refresh token: it is spent (rotation). Presenting one that was already spent means two parties hold it, so
 * the whole grant (every token in the family) is revoked and the caller has to connect again.
 */
export async function spendRefresh(db: D1Database, token: unknown): Promise<{ ok: true; grantId: string; scopes: string[] } | { ok: false; reason: "unknown" | "expired" | "revoked" | "reused" }> {
  if (!isCredential("refresh", token)) return { ok: false, reason: "unknown" };
  await ensureOAuth(db);
  const hash = await hashCredential(token);
  const row = await db.prepare("SELECT token_hash, kind, grant_id, scopes, expires_at, used_at, revoked_at FROM oauth_tokens WHERE token_hash = ? AND kind = 'refresh'").bind(hash).first<TokenRow>();
  if (!row || !timingSafeEqual(row.token_hash, hash)) return { ok: false, reason: "unknown" };
  if (row.revoked_at) return { ok: false, reason: "revoked" };
  const now = Date.now();
  const res = await db.prepare("UPDATE oauth_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND revoked_at IS NULL").bind(now, hash).run();
  if (!res.meta?.changes) {
    await revokeGrant(db, row.grant_id, "system", "refresh token reused");
    return { ok: false, reason: "reused" };
  }
  if (row.expires_at < now) return { ok: false, reason: "expired" };
  return { ok: true, grantId: row.grant_id, scopes: parseScopes(row.scopes) };
}

/** RFC 7009: a refresh token revokes its grant; an access token just itself. Only the client the token was issued to can. */
export async function revokeToken(db: D1Database, token: unknown, clientId: string): Promise<void> {
  const kind = isCredential("refresh", token) ? "refresh" : isCredential("access", token) ? "access" : null;
  if (!kind) return;
  await ensureOAuth(db);
  const hash = await hashCredential(token as string);
  const row = await db
    .prepare("SELECT t.grant_id, g.client_id FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id WHERE t.token_hash = ? AND t.kind = ?")
    .bind(hash, kind)
    .first<{ grant_id: string; client_id: string }>();
  if (!row || row.client_id !== clientId) return;
  if (kind === "refresh") await revokeGrant(db, row.grant_id, `client:${clientId}`.slice(0, 120), "revoked by the client");
  else await db.prepare("UPDATE oauth_tokens SET revoked_at = ? WHERE token_hash = ?").bind(Date.now(), hash).run();
}

/** Is this person still an admin of the workspace the grant reads? Checked on every refresh and every request. */
export async function stillAdmin(db: D1Database, userId: string, owner: Principal): Promise<boolean> {
  const row =
    owner.kind === "partner"
      ? await db.prepare("SELECT 1 AS ok FROM memberships WHERE user_id = ? AND role = 'partner_admin' AND partner_id = ?").bind(userId, owner.id).first<{ ok: number }>()
      : await db
          .prepare("SELECT 1 AS ok FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = ? AND m.role = 'org_admin' AND m.org_id = ? AND o.partner_id IS NULL")
          .bind(userId, owner.id)
          .first<{ ok: number }>();
  return !!row;
}

/**
 * The credential behind an OAuth access token, for /mcp: valid, unexpired, unrevoked, issued for this resource (the
 * audience) and still backed by an admin. Shaped like an API key so the MCP server and its data layer treat both
 * the same: same tenant rules, scope, rate limit (per grant) and audit.
 */
export async function authenticateAccessToken(db: D1Database, token: string, resource: string): Promise<AuthedKey | null> {
  if (!isCredential("access", token)) return null;
  await ensureOAuth(db);
  const hash = await hashCredential(token);
  const row = await db
    .prepare(
      `SELECT t.token_hash, t.scopes AS token_scopes, t.expires_at AS token_expires, t.revoked_at AS token_revoked, g.*
         FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id WHERE t.token_hash = ? AND t.kind = 'access'`,
    )
    .bind(hash)
    .first<GrantRow & { token_hash: string; token_scopes: string; token_expires: number; token_revoked: number | null }>();
  const now = Date.now();
  if (!row || !timingSafeEqual(row.token_hash, hash) || row.token_revoked || row.revoked_at || row.token_expires < now) return null;
  // Audience: a token issued for another resource is not accepted here (RFC 8707).
  if (row.resource !== resource) return null;
  const owner: Principal = { kind: row.owner_kind, id: row.owner_id };
  if (!(await stillAdmin(db, row.user_id, owner))) return null;
  if (!row.last_used_at || now - row.last_used_at > 60_000) await db.prepare("UPDATE oauth_grants SET last_used_at = ? WHERE id = ?").bind(now, row.id).run();
  return {
    id: row.id,
    name: row.client_name,
    last4: row.id.slice(-4),
    scopes: parseScopes(row.token_scopes) as Scope[],
    owner,
    createdAt: row.created_at,
    lastUsedAt: now,
    hideNames: !!row.hide_names,
    pseudonymSalt: row.pseudonym_salt,
    via: { kind: "oauth", clientId: row.client_id, clientName: row.client_name, userId: row.user_id, email: row.user_email },
  };
}

/* ------------------------------------------------------------------ the portal's list */

export type ConnectionView = {
  id: string;
  clientName: string;
  clientKind: "dcr" | "cimd";
  clientId: string;
  redirectHost: string | null;
  connectedBy: string;
  createdAt: number;
  lastUsedAt: number | null;
  expiresAt: number;
  hideNames: boolean;
  scopes: string[];
};

/** Live connections for this workspace: approved (a token was issued), not revoked, not expired. */
export async function listConnections(db: D1Database, owner: Principal): Promise<ConnectionView[]> {
  await ensureOAuth(db);
  const { results } = await db
    .prepare(
      `SELECT g.*, c.kind AS client_kind FROM oauth_grants g LEFT JOIN oauth_clients c ON c.id = g.client_id
        WHERE g.owner_kind = ? AND g.owner_id = ? AND g.revoked_at IS NULL AND g.expires_at > ?
          AND EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.grant_id = g.id)
        ORDER BY COALESCE(g.last_used_at, g.created_at) DESC LIMIT 100`,
    )
    .bind(owner.kind, owner.id, Date.now())
    .all<GrantRow & { client_kind: "dcr" | "cimd" | null }>();
  return results.map((g) => ({
    id: g.id,
    clientName: g.client_name,
    clientKind: g.client_kind ?? (g.client_id.startsWith("http") ? "cimd" : "dcr"),
    clientId: g.client_id.startsWith("http") ? g.client_id : "",
    redirectHost: g.redirect_host,
    connectedBy: g.user_email,
    createdAt: g.created_at,
    lastUsedAt: g.last_used_at,
    expiresAt: g.expires_at,
    hideNames: !!g.hide_names,
    scopes: parseScopes(g.scopes),
  }));
}

/** The portal's Revoke: only a grant of this workspace. */
export async function revokeConnection(db: D1Database, owner: Principal, grantId: string, userId: string): Promise<boolean> {
  await ensureOAuth(db);
  const g = await db.prepare("SELECT id FROM oauth_grants WHERE id = ? AND owner_kind = ? AND owner_id = ? AND revoked_at IS NULL").bind(grantId, owner.kind, owner.id).first<{ id: string }>();
  if (!g) return false;
  return revokeGrant(db, g.id, userId, "revoked in the portal");
}
