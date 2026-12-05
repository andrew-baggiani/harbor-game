import type { D1Database } from "@/server/env";
import { Forbidden, assertOrgAdmin, assertOrgMember, assertPartnerAdmin, type Access } from "@/server/db";
import {
  EMPTY_PLAYBOOK,
  PlaybookError,
  readStored,
  resolvePlaybook,
  sanitizePlaybook,
  type Playbook,
  type PlaybookFields,
} from "@/content/playbook";

// "Your playbook" storage. Two tables, created on first use (like partner_brand and leads), so nothing has to be
// migrated before this ships:
//   playbooks          the current record per level: ("partner", partner id) holds the MSP's defaults,
//                      ("org", org id) holds only the fields a client overrides.
//   playbook_history   every save, so the evidence pack can show the procedure in force on the training date.
// Records are JSON of sanitized PlaybookFields (src/content/playbook.ts); they're read leniently and resolved at
// read time, so a default the MSP changes reaches every client that inherits it.

export type Level = "partner" | "org";

let ready: Promise<void> | null = null;
function ensure(db: D1Database): Promise<void> {
  ready ??= (async () => {
    await db
      .prepare("CREATE TABLE IF NOT EXISTS playbooks (scope TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT, PRIMARY KEY (scope, id))")
      .run();
    await db
      .prepare("CREATE TABLE IF NOT EXISTS playbook_history (scope TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, saved_at INTEGER NOT NULL, by_user TEXT)")
      .run();
    await db.prepare("CREATE INDEX IF NOT EXISTS playbook_history_at ON playbook_history (scope, id, saved_at)").run();
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

async function fieldsAt(db: D1Database, scope: Level, id: string | null, at?: number): Promise<PlaybookFields> {
  if (!id) return {};
  await ensure(db);
  const row =
    at === undefined
      ? await db.prepare("SELECT data FROM playbooks WHERE scope = ? AND id = ?").bind(scope, id).first<{ data: string }>()
      : await db
          .prepare("SELECT data FROM playbook_history WHERE scope = ? AND id = ? AND saved_at <= ? ORDER BY saved_at DESC LIMIT 1")
          .bind(scope, id, at)
          .first<{ data: string }>();
  return row ? readStored(row.data, scope) : {};
}

type OrgBits = { id: string; partner_id: string | null; name: string; domain: string | null };

async function orgBits(db: D1Database, orgId: string): Promise<OrgBits | null> {
  return db.prepare("SELECT id, partner_id, name, domain FROM orgs WHERE id = ?").bind(orgId).first<OrgBits>();
}

/** The merged playbook for a client, now or as it stood at a moment (from the save history). No permission check:
 *  callers have already proven access to the org. */
export async function playbookForOrg(db: D1Database, orgId: string | null, at?: number): Promise<Playbook> {
  if (!orgId) return EMPTY_PLAYBOOK;
  const org = await orgBits(db, orgId);
  if (!org) return EMPTY_PLAYBOOK;
  const [p, o] = await Promise.all([fieldsAt(db, "partner", org.partner_id, at), fieldsAt(db, "org", org.id, at)]);
  return resolvePlaybook(p, o, { companyName: org.name });
}

/** The merged playbook for many clients at once (the API's client summaries). */
export async function playbooksForOrgs(db: D1Database, orgs: { id: string; partner_id: string | null; name: string }[]): Promise<Map<string, Playbook>> {
  const out = new Map<string, Playbook>();
  if (!orgs.length) return out;
  await ensure(db);
  const partners = [...new Set(orgs.map((o) => o.partner_id).filter((p): p is string => !!p))];
  const keys = [...orgs.map((o) => ["org", o.id]), ...partners.map((p) => ["partner", p])];
  const rows = new Map<string, string>();
  // D1 takes up to 100 bound values a statement: two per key.
  for (let i = 0; i < keys.length; i += 45) {
    const chunk = keys.slice(i, i + 45);
    const { results } = await db
      .prepare(`SELECT scope, id, data FROM playbooks WHERE ${chunk.map(() => "(scope = ? AND id = ?)").join(" OR ")}`)
      .bind(...chunk.flat())
      .all<{ scope: string; id: string; data: string }>();
    for (const r of results) rows.set(`${r.scope}|${r.id}`, r.data);
  }
  for (const o of orgs) {
    const p = o.partner_id ? readStored(rows.get(`partner|${o.partner_id}`) ?? "{}", "partner") : {};
    out.set(o.id, resolvePlaybook(p, readStored(rows.get(`org|${o.id}`) ?? "{}", "org"), { companyName: o.name }));
  }
  return out;
}

/** The learner's own: the playbook for the org their decisions are filed under. */
export async function playbookForLearner(db: D1Database, a: Access, orgId: string | null): Promise<Playbook> {
  if (!orgId) return EMPTY_PLAYBOOK;
  await assertOrgMember(db, a, orgId);
  return playbookForOrg(db, orgId);
}

/** The most common email domain among a client's people: a hint for the forward-to address, never saved by itself. */
async function peopleDomain(db: D1Database, orgId: string): Promise<string | null> {
  const row = await db
    .prepare(
      "SELECT lower(substr(u.email, instr(u.email, '@') + 1)) AS d, COUNT(*) AS n FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? GROUP BY d ORDER BY n DESC LIMIT 1",
    )
    .bind(orgId)
    .first<{ d: string | null }>();
  return row?.d || null;
}

export type PlaybookEditor = {
  level: Level;
  /** What this level has stored itself. At org level, absent keys inherit. */
  own: PlaybookFields;
  /** The MSP's defaults an org inherits (org level only; {} for a direct customer). */
  defaults: PlaybookFields;
  resolved: Playbook;
  /** Prefill hints: the org's name and email domain (from the org record or the directory import). */
  suggest: { companyName: string | null; domain: string | null };
  updatedAt: number | null;
};

export async function editorForOrg(db: D1Database, a: Access, orgId: string): Promise<PlaybookEditor> {
  const org = await assertOrgAdmin(db, a, orgId);
  await ensure(db);
  const [defaults, ownRow, domain] = await Promise.all([
    fieldsAt(db, "partner", org.partner_id),
    db.prepare("SELECT data, updated_at FROM playbooks WHERE scope = 'org' AND id = ?").bind(orgId).first<{ data: string; updated_at: number }>(),
    org.domain ? Promise.resolve(org.domain) : peopleDomain(db, orgId),
  ]);
  const own = ownRow ? readStored(ownRow.data, "org") : {};
  return {
    level: "org",
    own,
    defaults,
    resolved: resolvePlaybook(defaults, own, { companyName: org.name }),
    suggest: { companyName: org.name, domain: domain ?? null },
    updatedAt: ownRow?.updated_at ?? null,
  };
}

export async function editorForPartner(db: D1Database, a: Access, partnerId: string): Promise<PlaybookEditor> {
  assertPartnerAdmin(a, partnerId);
  await ensure(db);
  const row = await db.prepare("SELECT data, updated_at FROM playbooks WHERE scope = 'partner' AND id = ?").bind(partnerId).first<{ data: string; updated_at: number }>();
  const own = row ? readStored(row.data, "partner") : {};
  return { level: "partner", own, defaults: {}, resolved: resolvePlaybook(own, {}, {}), suggest: { companyName: null, domain: null }, updatedAt: row?.updated_at ?? null };
}

/**
 * Saves one level's record. The whole record is replaced by what was sent: at org level, a key left out means
 * "inherit", a key sent as "" means "blank on purpose". Throws PlaybookError (a 400 with the field) on bad input.
 */
export async function savePlaybook(db: D1Database, a: Access, level: Level, id: string, input: unknown): Promise<PlaybookFields> {
  if (level === "org") await assertOrgAdmin(db, a, id);
  else if (level === "partner") assertPartnerAdmin(a, id);
  else throw new Forbidden("Unknown playbook level");
  const clean = sanitizePlaybook(input, level);
  const data = JSON.stringify(clean);
  if (data.length > 250_000) throw new PlaybookError("logo", "That's too much to save. Try a smaller logo.");
  await ensure(db);
  const now = Date.now();
  await db.batch([
    db
      .prepare(
        "INSERT INTO playbooks (scope, id, data, updated_at, updated_by) VALUES (?, ?, ?, ?, ?) ON CONFLICT(scope, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
      )
      .bind(level, id, data, now, a.user.id),
    // History keeps the procedure, not the logo: the evidence needs what people were told, and logos are big.
    db.prepare("INSERT INTO playbook_history (scope, id, data, saved_at, by_user) VALUES (?, ?, ?, ?, ?)").bind(level, id, JSON.stringify({ ...clean, logo: undefined }), now, a.user.id),
  ]);
  return clean;
}

/**
 * The client's playbook through time, from the save history, for stamping decisions: "what did this company's
 * playbook say when this person made this call?" One query per level, then lookups in memory.
 */
export async function playbookTimeline(db: D1Database, orgId: string): Promise<(ts: number) => Playbook> {
  const org = await orgBits(db, orgId);
  if (!org) return () => EMPTY_PLAYBOOK;
  await ensure(db);
  const load = async (scope: Level, id: string | null) => {
    if (!id) return [] as { at: number; f: PlaybookFields }[];
    const { results } = await db
      .prepare("SELECT data, saved_at FROM playbook_history WHERE scope = ? AND id = ? ORDER BY saved_at")
      .bind(scope, id)
      .all<{ data: string; saved_at: number }>();
    return results.map((r) => ({ at: r.saved_at, f: readStored(r.data, scope) }));
  };
  const [p, o] = await Promise.all([load("partner", org.partner_id), load("org", org.id)]);
  const at = (list: { at: number; f: PlaybookFields }[], ts: number) => {
    let hit: PlaybookFields = {};
    for (const x of list) if (x.at <= ts) hit = x.f;
    return hit;
  };
  return (ts) => resolvePlaybook(at(p, ts), at(o, ts), { companyName: org.name });
}
