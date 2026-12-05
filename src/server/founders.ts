// Founding price eligibility. An explicit flag per email, set when someone confirms a waitlist or trial sign-up by
// email before the cutoff (or by the owner), instead of "this email appears in the leads table".
import type { D1Database } from "@/server/env";
import { FOUNDING_CUTOFF, LEGACY_FOUNDER_BEFORE } from "@/content/pricing";

let ready = false;
async function ensure(db: D1Database) {
  if (ready) return;
  await db
    .prepare("CREATE TABLE IF NOT EXISTS founders (email TEXT PRIMARY KEY, source TEXT NOT NULL, created_at INTEGER NOT NULL)")
    .run();
  // Sign-ups from before email confirmation existed keep the founding price they were promised. Only rows older
  // than the fixed date below are carried over, so new unconfirmed sign-ups never get it. Idempotent.
  await db
    .prepare(
      `INSERT OR IGNORE INTO founders (email, source, created_at)
       SELECT lower(email), 'legacy-' || kind, MIN(created_at) * 1000 FROM leads
        WHERE kind IN ('waitlist', 'trial') AND created_at < ? GROUP BY lower(email)`,
    )
    .bind(Math.floor(LEGACY_FOUNDER_BEFORE / 1000))
    .run()
    .catch(() => {}); // no leads table yet
  ready = true;
}

/** Flags an email for the founding price, if the offer is still open. Returns whether it was flagged. */
export async function markFounder(db: D1Database, email: string, source: "waitlist" | "trial" | "owner", at = Date.now()): Promise<boolean> {
  await ensure(db);
  if (source !== "owner" && at >= FOUNDING_CUTOFF) return false;
  await db.prepare("INSERT OR IGNORE INTO founders (email, source, created_at) VALUES (?, ?, ?)").bind(email.toLowerCase(), source, at).run();
  return true;
}

export async function unmarkFounder(db: D1Database, email: string) {
  await ensure(db);
  await db.prepare("DELETE FROM founders WHERE email = ?").bind(email.toLowerCase()).run();
}

export async function isFounder(db: D1Database, email: string): Promise<boolean> {
  try {
    await ensure(db);
    return !!(await db.prepare("SELECT 1 AS ok FROM founders WHERE email = ?").bind(email.toLowerCase()).first());
  } catch {
    return false;
  }
}

export async function founderEmails(db: D1Database): Promise<Set<string>> {
  await ensure(db);
  const { results } = await db.prepare("SELECT email FROM founders").all<{ email: string }>();
  return new Set(results.map((r) => r.email));
}
