import type { D1Database } from "@/server/env";
import { cleanProgram, DEFAULT_PROGRAM, programFor, type Program } from "@/content/week/program";
import { isPackage } from "@/content/week/packages";

// Training programs (src/content/week/program.ts) in the database: each client's main campaign carries its program,
// and a partner can keep a default for new clients. Columns and the table are added on first use, like the pilot
// tables, so no migration step is needed.

let ready = false;
export async function ensureProgram(db: D1Database) {
  if (ready) return;
  await db.prepare("ALTER TABLE campaigns ADD COLUMN pace TEXT").run().catch(() => {});
  await db.prepare("ALTER TABLE campaigns ADD COLUMN window_days INTEGER").run().catch(() => {});
  await db
    .prepare("CREATE TABLE IF NOT EXISTS partner_programs (partner_id TEXT PRIMARY KEY, shifts TEXT NOT NULL, pace TEXT NOT NULL, window_days INTEGER NOT NULL, updated_at INTEGER NOT NULL)")
    .run();
  // Packages (src/content/week/packages.ts). NULL reads as Night Week, so programs saved before packages don't change.
  await db.prepare("ALTER TABLE campaigns ADD COLUMN package TEXT").run().catch(() => {});
  await db.prepare("ALTER TABLE campaigns ADD COLUMN extras TEXT").run().catch(() => {});
  await db.prepare("ALTER TABLE partner_programs ADD COLUMN package TEXT").run().catch(() => {});
  await db.prepare("ALTER TABLE partner_programs ADD COLUMN extras TEXT").run().catch(() => {});
  ready = true;
}

const NOT_TRACK = "shifts NOT LIKE '%track-%'";

export type CampaignRow = {
  id: string;
  shifts: string;
  due_at: number | null;
  pace: string | null;
  window_days: number | null;
  package?: string | null;
  extras?: string | null;
};

function parseExtras(raw: string | null | undefined): Program["extras"] | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as Program["extras"];
  } catch {
    return undefined;
  }
}

/** A campaign row as a program. Campaigns from before programs (Monday only, maybe a due date) read as the default. */
export function fromRow(r: CampaignRow | null, fallback: Program): Program {
  if (!r || !r.pace) return r?.due_at ? cleanProgram({ ...fallback, pace: "sprint", dueAt: r.due_at }) : fallback;
  let shifts: string[] = [];
  try {
    shifts = JSON.parse(r.shifts) as string[];
  } catch {
    /* default below */
  }
  return cleanProgram({
    shifts,
    pace: r.pace as Program["pace"],
    windowDays: r.window_days ?? undefined,
    dueAt: r.due_at,
    package: isPackage(r.package) ? r.package : undefined,
    extras: parseExtras(r.extras),
  });
}

export async function partnerDefault(db: D1Database, partnerId: string | null): Promise<Program> {
  await ensureProgram(db);
  if (!partnerId) return DEFAULT_PROGRAM;
  const r = await db
    .prepare("SELECT shifts, pace, window_days, package, extras FROM partner_programs WHERE partner_id = ?")
    .bind(partnerId)
    .first<{ shifts: string; pace: string; window_days: number; package: string | null; extras: string | null }>();
  if (!r) return DEFAULT_PROGRAM;
  return cleanProgram({
    shifts: JSON.parse(r.shifts) as string[],
    pace: r.pace as Program["pace"],
    windowDays: r.window_days,
    package: isPackage(r.package) ? r.package : undefined,
    extras: parseExtras(r.extras),
  });
}

export async function savePartnerDefault(db: D1Database, partnerId: string, p: Program) {
  await ensureProgram(db);
  const prev = await partnerDefault(db, partnerId);
  // The new-hire shift applies to people enrolled after it's switched on, so clients inheriting this default
  // don't suddenly owe it for staff who joined before.
  const since = p.extras?.newHire ? (prev.extras.newHire && prev.extras.newHireSince ? prev.extras.newHireSince : Date.now()) : null;
  const c = cleanProgram({ ...p, extras: { ...p.extras, newHireSince: since } });
  await db
    .prepare(
      `INSERT INTO partner_programs (partner_id, shifts, pace, window_days, package, extras, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(partner_id) DO UPDATE SET shifts = excluded.shifts, pace = excluded.pace, window_days = excluded.window_days,
         package = excluded.package, extras = excluded.extras, updated_at = excluded.updated_at`,
    )
    .bind(partnerId, JSON.stringify(c.shifts), c.pace, c.windowDays, c.package, JSON.stringify(c.extras), Date.now())
    .run();
  return c;
}

export async function mainCampaign(db: D1Database, orgId: string): Promise<CampaignRow | null> {
  await ensureProgram(db);
  return db
    .prepare(`SELECT id, shifts, due_at, pace, window_days, package, extras FROM campaigns WHERE org_id = ? AND ${NOT_TRACK} ORDER BY created_at DESC LIMIT 1`)
    .bind(orgId)
    .first<CampaignRow>();
}

/** The program an org runs: its own, else its partner's default, else ours. */
export async function orgProgram(db: D1Database, orgId: string): Promise<Program> {
  const org = await db.prepare("SELECT partner_id FROM orgs WHERE id = ?").bind(orgId).first<{ partner_id: string | null }>();
  const fallback = await partnerDefault(db, org?.partner_id ?? null);
  return fromRow(await mainCampaign(db, orgId), fallback);
}

/** A learner's program and the day their clock started (when they were assigned, else when they joined). */
export async function learnerProgram(db: D1Database, userId: string, orgId: string | null): Promise<{ program: Program; start: number } | null> {
  if (!orgId) return null;
  const member = await db
    .prepare("SELECT created_at FROM memberships WHERE user_id = ? AND org_id = ? AND role = 'learner'")
    .bind(userId, orgId)
    .first<{ created_at: number }>();
  if (!member) return null;
  const program = await orgProgram(db, orgId);
  const c = await mainCampaign(db, orgId);
  const assigned = c
    ? await db.prepare("SELECT created_at FROM assignments WHERE campaign_id = ? AND user_id = ?").bind(c.id, userId).first<{ created_at: number }>()
    : null;
  const start = assigned?.created_at ?? member.created_at;
  // This person's own view: with the new-hire shift first if they joined since it was switched on.
  return { program: programFor(program, start), start };
}
