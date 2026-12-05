// Ending someone's place in an org. Shared by the owner console (removeMember in owner.ts) and the portal's
// "Remove" on the People list (partner admins for their clients, org admins for their own org).
//
// What removal does: deletes the membership (so they no longer count as an active learner, which is what seats,
// usage and PSA billing sync measure) and their program assignments (so no more reminders or due dates). It never
// touches the events table: every decision they made stays in the decision log and the evidence pack.
import type { D1Database, Env } from "@/server/env";
import { assertOrgAdmin, type Access } from "@/server/db";

export type MembershipRow = { id: string; user_id: string; org_id: string | null; partner_id: string | null; role: string };

/** Deletes one membership (and, for a learner, their assignments in that org), then fires learner.removed. */
export async function endMembership(db: D1Database, env: Env, m: MembershipRow): Promise<void> {
  const stmts = [db.prepare("DELETE FROM memberships WHERE id = ?").bind(m.id)];
  if (m.role === "learner" && m.org_id) stmts.push(db.prepare("DELETE FROM assignments WHERE org_id = ? AND user_id = ?").bind(m.org_id, m.user_id));
  await db.batch(stmts);
  // Webhooks (learner.removed, feeds PSA billing counts). Loaded lazily so this module stays light.
  if (m.role === "learner" && m.org_id) {
    const who = await db.prepare("SELECT email FROM users WHERE id = ?").bind(m.user_id).first<{ email: string }>();
    const { learnerRemoved } = await import("@/server/api/events");
    await learnerRemoved(db, env, m.org_id, { id: m.user_id, email: who?.email ?? null });
  }
}

export type RemoveOutcome = {
  removed: { userId: string; email: string; adminRemoved: boolean }[];
  skipped: { userId: string; email: string | null; reason: string }[];
};

export const MAX_REMOVE_AT_ONCE = 200;

/**
 * Removes people from one org's training. `access` must be an admin of the org (directly, or as the partner admin
 * of its MSP); assertOrgAdmin enforces that before anything is read. With includeAdmin, their org-admin access goes
 * too, except that the org's last admin can't be removed (someone has to be able to manage it).
 */
export async function removeLearners(
  db: D1Database,
  env: Env,
  access: Access,
  orgId: string,
  userIds: string[],
  opts: { includeAdmin?: boolean } = {},
): Promise<RemoveOutcome> {
  await assertOrgAdmin(db, access, orgId);
  const ids = [...new Set(userIds.filter((u) => typeof u === "string" && /^[A-Za-z0-9_]{1,80}$/.test(u)))].slice(0, MAX_REMOVE_AT_ONCE);
  const out: RemoveOutcome = { removed: [], skipped: [] };
  if (!ids.length) return out;
  const { results: rows } = await db
    .prepare(
      `SELECT m.id, m.user_id, m.org_id, m.partner_id, m.role, u.email FROM memberships m JOIN users u ON u.id = m.user_id
        WHERE m.org_id = ? AND m.user_id IN (${ids.map(() => "?").join(", ")})`,
    )
    .bind(orgId, ...ids)
    .all<MembershipRow & { email: string }>();
  const admins = await db.prepare("SELECT COUNT(*) AS n FROM memberships WHERE org_id = ? AND role = 'org_admin'").bind(orgId).first<{ n: number }>();
  let adminsLeft = admins?.n ?? 0;
  for (const userId of ids) {
    const mine = rows.filter((r) => r.user_id === userId);
    const learner = mine.find((r) => r.role === "learner");
    const admin = mine.find((r) => r.role === "org_admin");
    const email = mine[0]?.email ?? null;
    if (!learner && !(opts.includeAdmin && admin)) {
      out.skipped.push({ userId, email, reason: "Not a learner in this organization." });
      continue;
    }
    const dropAdmin = !!(opts.includeAdmin && admin);
    if (dropAdmin && adminsLeft <= 1) {
      out.skipped.push({ userId, email, reason: "They're the organization's only admin. Add another admin first." });
      continue;
    }
    if (learner) await endMembership(db, env, learner);
    if (dropAdmin && admin) {
      await endMembership(db, env, admin);
      adminsLeft--;
    }
    out.removed.push({ userId, email: email ?? "", adminRemoved: dropAdmin });
  }
  return out;
}
