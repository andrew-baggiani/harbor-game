// Additive schema changes, applied on first use (the same pattern as leads, pilot and the API tables), so a deploy
// needs no manual migration. Each is backward compatible: a new column with a default, or a new table.
//   memberships.status        'active' (default: every existing membership) or 'pending' (an invite not yet accepted)
//   magic_links.membership_id the invite a sign-in link accepts when it's used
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
  })().catch((err) => {
    ready = null; // try again on the next request
    throw err;
  });
  return ready;
}
