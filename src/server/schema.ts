// Additive schema changes, applied on first use (the same pattern as leads, pilot and the API tables), so a deploy
// needs no manual migration. Each is backward compatible: a new column with a default, or a new table.
//   memberships.status        'active' (default: every existing membership) or 'pending' (an invite not yet accepted)
//   magic_links.membership_id the invite a sign-in link accepts when it's used
//   signin_requests           sign-in links for addresses with no account yet: the user row is made only when one is used
//   orgs.after_hours_enabled  the After Hours bonus offer, 1 (default: every existing org) or 0 (hidden by an admin)
import type { D1Database } from "@/server/env";

let ready: Promise<void> | null = null;

async function columns(db: D1Database, table: string): Promise<Set<string>> {
  const { results } = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
  return new Set((results ?? []).map((r) => r.name));
}

async function addColumn(db: D1Database, table: string, column: string, ddl: string) {
  if ((await columns(db, table)).has(column)) return;
  // Two Workers can race here; the loser's "duplicate column" error is harmless.
  await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${ddl}`).run().catch(() => {});
}

export function ensureSchema(db: D1Database): Promise<void> {
  ready ??= (async () => {
    await addColumn(db, "memberships", "status", "status TEXT NOT NULL DEFAULT 'active'");
    await addColumn(db, "magic_links", "membership_id", "membership_id TEXT");
    // After Hours, the bonus missions after Monday (src/server/afterhours.ts): on unless an admin hides it.
    await addColumn(db, "orgs", "after_hours_enabled", "after_hours_enabled INTEGER NOT NULL DEFAULT 1");
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS signin_requests (
          token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, next_path TEXT, expires_at INTEGER NOT NULL, used_at INTEGER, created_at INTEGER NOT NULL)`,
      )
      .run();
    await db.prepare("CREATE INDEX IF NOT EXISTS signin_requests_email ON signin_requests(email, expires_at)").run();
  })().catch((err) => {
    ready = null; // try again on the next request
    throw err;
  });
  return ready;
}
