import type { D1Database } from "@/server/env";
import { Forbidden, assertOrgAdmin, eventOrg, type Access } from "@/server/db";
import { FILE_IDS, MISSION_IDS, cleanIds, tierOf, type Tier } from "@/content/afterhours";

// After Hours: the bonus missions after Monday (src/content/afterhours.ts). Stored apart from everything that counts:
// its own table, never the events table, so it can't touch Monday's score, completion, compliance status, the
// evidence pack or billing. One row per learner per org: the missions and files they've ever done there, and the
// tier that earns ("Night shift: gold"). Created on first use, like the playbook tables.
//
// The per-org switch is a column on orgs (src/server/schema.ts), default on: an MSP or client admin can hide the offer.

let ready: Promise<void> | null = null;
function ensure(db: D1Database): Promise<void> {
  ready ??= db
    .prepare(
      "CREATE TABLE IF NOT EXISTS after_hours (user_id TEXT NOT NULL, org_id TEXT NOT NULL, missions TEXT NOT NULL, files TEXT NOT NULL, tier TEXT, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, org_id))",
    )
    .run()
    .then(() => {})
    .catch((err) => {
      ready = null;
      throw err;
    });
  return ready;
}

/** Is the bonus offered to this org's learners? On unless an admin switched it off (and on when there's no org). */
export async function afterHoursEnabled(db: D1Database, orgId: string | null): Promise<boolean> {
  if (!orgId) return true;
  const row = await db
    .prepare("SELECT after_hours_enabled AS on_ FROM orgs WHERE id = ?")
    .bind(orgId)
    .first<{ on_: number | null }>()
    .catch(() => null);
  return row?.on_ !== 0;
}

export async function setAfterHoursEnabled(db: D1Database, a: Access, orgId: string, enabled: boolean) {
  await assertOrgAdmin(db, a, orgId);
  await db.prepare("UPDATE orgs SET after_hours_enabled = ? WHERE id = ?").bind(enabled ? 1 : 0, orgId).run();
}

type Row = { missions: string; files: string; tier: string | null };

function parse(raw: string | null | undefined): unknown {
  try {
    return JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
}

/**
 * A learner's night-shift note: merged with what they've done before (never goes down), tier recomputed from the
 * content. Only known mission and file ids count, and only in an org the learner belongs to with the bonus on.
 */
export async function recordNightShift(db: D1Database, a: Access, requestedOrg: string | null, input: { missions?: unknown; files?: unknown }) {
  const orgId = eventOrg(a, requestedOrg);
  if (!(await afterHoursEnabled(db, orgId))) throw new Forbidden("After Hours is turned off for this organization");
  await ensure(db);
  const prev = await db.prepare("SELECT missions, files, tier FROM after_hours WHERE user_id = ? AND org_id = ?").bind(a.user.id, orgId).first<Row>();
  const p = prev ? { m: parse(prev.missions) as unknown[], f: parse(prev.files) as unknown[] } : { m: [], f: [] };
  const missions = cleanIds([...(Array.isArray(p.m) ? p.m : []), ...(Array.isArray(input.missions) ? input.missions : [])], MISSION_IDS);
  const files = cleanIds([...(Array.isArray(p.f) ? p.f : []), ...(Array.isArray(input.files) ? input.files : [])], FILE_IDS);
  const tier = tierOf(missions.length, files.length);
  await db
    .prepare(
      `INSERT INTO after_hours (user_id, org_id, missions, files, tier, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, org_id) DO UPDATE SET missions = excluded.missions, files = excluded.files, tier = excluded.tier, updated_at = excluded.updated_at`,
    )
    .bind(a.user.id, orgId, JSON.stringify(missions), JSON.stringify(files), tier, Date.now())
    .run();
  return { orgId, missions, files, tier };
}

function asTier(t: string | null | undefined): Tier | null {
  return t === "bronze" || t === "silver" || t === "gold" ? t : null;
}

/** One learner's night-shift note in an org, for their home page. */
export async function nightShiftFor(db: D1Database, userId: string, orgId: string | null): Promise<{ tier: Tier | null; missions: number; files: number } | null> {
  if (!orgId) return null;
  await ensure(db);
  const row = await db.prepare("SELECT missions, files, tier FROM after_hours WHERE user_id = ? AND org_id = ?").bind(userId, orgId).first<Row>();
  if (!row) return null;
  return { tier: asTier(row.tier), missions: cleanIds(parse(row.missions), MISSION_IDS).length, files: cleanIds(parse(row.files), FILE_IDS).length };
}

/** Everyone's tier in an org, for the admin's people list. */
export async function nightShiftsForOrg(db: D1Database, orgId: string): Promise<Map<string, Tier>> {
  await ensure(db);
  const { results } = await db.prepare("SELECT user_id, tier FROM after_hours WHERE org_id = ?").bind(orgId).all<{ user_id: string; tier: string | null }>();
  const out = new Map<string, Tier>();
  for (const r of results ?? []) {
    const t = asTier(r.tier);
    if (t) out.set(r.user_id, t);
  }
  return out;
}
