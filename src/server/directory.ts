import type { D1Database } from "@/server/env";
import type { Access } from "@/server/db";
import { assertOrgAdmin } from "@/server/db";
import { newId } from "@/server/crypto";
import type { DirectoryPerson, Provider } from "@/server/oauth";

// One-time directory imports (Microsoft 365, Google Workspace). The access token is used once in the callback and
// never stored; the list of names and emails waits here for the admin to pick from, then expires after a day.

let ready = false;
async function ensure(db: D1Database) {
  if (ready) return;
  await db
    .prepare("CREATE TABLE IF NOT EXISTS directory_imports (id TEXT PRIMARY KEY, org_id TEXT NOT NULL, by_user TEXT NOT NULL, provider TEXT NOT NULL, people TEXT NOT NULL, created_at INTEGER NOT NULL)")
    .run();
  ready = true;
}

const DAY = 86_400_000;

export async function saveImport(db: D1Database, orgId: string, userId: string, provider: Provider, people: DirectoryPerson[]): Promise<string> {
  await ensure(db);
  await db.prepare("DELETE FROM directory_imports WHERE created_at < ?").bind(Date.now() - DAY).run();
  const id = newId("di_");
  await db
    .prepare("INSERT INTO directory_imports (id, org_id, by_user, provider, people, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, orgId, userId, provider, JSON.stringify(people), Date.now())
    .run();
  return id;
}

/** The imported list, for the admin who ran it, marked with who's already on the team. */
export async function readImport(db: D1Database, a: Access, orgId: string, id: string) {
  await ensure(db);
  await assertOrgAdmin(db, a, orgId);
  const row = await db
    .prepare("SELECT provider, people, created_at FROM directory_imports WHERE id = ? AND org_id = ? AND by_user = ? AND created_at > ?")
    .bind(id, orgId, a.user.id, Date.now() - DAY)
    .first<{ provider: Provider; people: string; created_at: number }>();
  if (!row) return null;
  const { results } = await db
    .prepare("SELECT u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? AND m.role = 'learner'")
    .bind(orgId)
    .all<{ email: string }>();
  const enrolled = new Set(results.map((r) => r.email.toLowerCase()));
  const people = (JSON.parse(row.people) as DirectoryPerson[]).map((p) => ({ ...p, enrolled: enrolled.has(p.email) }));
  return { provider: row.provider, people };
}
