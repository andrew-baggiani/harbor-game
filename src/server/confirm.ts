// One-time email confirmation links for things an anonymous visitor starts from the website (a partner application,
// a self-serve trial). Nothing is created until the person who owns the mailbox clicks. Tokens are stored hashed.
import type { D1Database } from "@/server/env";
import { newToken, sha256 } from "@/server/crypto";

export type ConfirmKind = "partner" | "trial" | "waitlist";
const TTL = 24 * 60 * 60 * 1000;
let ready = false;

async function ensure(db: D1Database) {
  if (ready) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS email_confirmations (
        token_hash TEXT PRIMARY KEY, kind TEXT NOT NULL, lead_id TEXT NOT NULL, email TEXT NOT NULL,
        created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER)`,
    )
    .run();
  ready = true;
}

export async function createConfirmation(db: D1Database, kind: ConfirmKind, leadId: string, email: string): Promise<string> {
  await ensure(db);
  const token = newToken();
  await db
    .prepare("INSERT INTO email_confirmations (token_hash, kind, lead_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(await sha256(token), kind, leadId, email, Date.now(), Date.now() + TTL)
    .run();
  return token;
}

type Row = { kind: ConfirmKind; lead_id: string; email: string; expires_at: number; used_at: number | null };

/** The confirmation behind a token, if it is still usable. Doesn't use it up. */
export async function peekConfirmation(db: D1Database, token: string): Promise<Row | null> {
  await ensure(db);
  if (!token) return null;
  const row = await db
    .prepare("SELECT kind, lead_id, email, expires_at, used_at FROM email_confirmations WHERE token_hash = ?")
    .bind(await sha256(token))
    .first<Row>();
  return row && !row.used_at && row.expires_at > Date.now() ? row : null;
}

/** Uses the token up (once). */
export async function consumeConfirmation(db: D1Database, token: string): Promise<Row | null> {
  const row = await peekConfirmation(db, token);
  if (!row) return null;
  const out = await db
    .prepare("UPDATE email_confirmations SET used_at = ? WHERE token_hash = ? AND used_at IS NULL")
    .bind(Date.now(), await sha256(token))
    .run();
  return out.meta?.changes ? row : null;
}
