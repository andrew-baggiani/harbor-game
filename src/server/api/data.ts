// What the v1 API returns, built from the same tables and rules the portal uses (src/server/db.ts, program.ts,
// evidence.ts). Every function here takes an org id the caller has already proven it owns (see v1.ts); the ones that
// reuse portal functions also pass an access context that only covers the key's own tenant, so the portal's own
// permission checks run as well.
import type { D1Database } from "@/server/env";
import type { Access } from "@/server/db";
import { orgDetail } from "@/server/db";
import { ensureProgram, fromRow, partnerDefault, type CampaignRow } from "@/server/program";
import { programDone, programDue, programFor, programMinutes, type Program } from "@/content/week/program";
import { packageDef, type PackageId } from "@/content/week/packages";
import { shiftName } from "@/content/week/order";
import type { Principal } from "@/server/api/core";
import { playbooksForOrgs } from "@/server/playbook";
import { EMPTY_PLAYBOOK, coveredTopics, forwardAddress, hasProcedures, type Playbook } from "@/content/playbook";

const iso = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString() : null);
const DAY = 86_400_000;

/** An access context that can do exactly what the key's owner can: one partner's clients, or one org. Read paths only. */
export function keyAccess(p: Principal, keyId: string): Access {
  return {
    user: { id: `apikey:${keyId}`, email: `api-key+${keyId}@api.invalid`, name: null },
    memberships: [
      {
        id: `api:${keyId}`,
        role: p.kind === "partner" ? "partner_admin" : "org_admin",
        org_id: p.kind === "org" ? p.id : null,
        partner_id: p.kind === "partner" ? p.id : null,
        display_name: null,
        org_name: null,
        partner_name: null,
        org_partner_id: null,
      },
    ],
  };
}

export type OrgRow = { id: string; partner_id: string | null; name: string; domain: string | null; created_at: number };

/** The org, only if this principal owns it. */
export async function ownedOrg(db: D1Database, p: Principal, orgId: string): Promise<OrgRow | null> {
  if (!/^[A-Za-z0-9_]{1,80}$/.test(orgId)) return null;
  const sql =
    p.kind === "partner"
      ? "SELECT id, partner_id, name, domain, created_at FROM orgs WHERE id = ? AND partner_id = ?"
      : "SELECT id, partner_id, name, domain, created_at FROM orgs WHERE id = ? AND id = ?";
  return db.prepare(sql).bind(orgId, p.id).first<OrgRow>();
}

/** Org ids this principal owns, sorted, after `after`, at most `limit + 1` (to tell if there's more). */
export async function ownedOrgIds(db: D1Database, p: Principal, after: string | null, limit: number): Promise<string[]> {
  const sql =
    p.kind === "partner"
      ? "SELECT id FROM orgs WHERE partner_id = ? AND id > ? ORDER BY id LIMIT ?"
      : "SELECT id FROM orgs WHERE id = ? AND id > ? ORDER BY id LIMIT ?";
  const { results } = await db.prepare(sql).bind(p.id, after ?? "", limit + 1).all<{ id: string }>();
  return results.map((r) => r.id);
}

export type ClientStatus = "no_learners" | "not_started" | "in_progress" | "due_soon" | "overdue" | "complete";

export type ClientSummary = {
  id: string;
  object: "client";
  name: string;
  domain: string | null;
  created_at: string | null;
  active_learners: number;
  learners: { total: number; completed: number; in_progress: number; not_started: number };
  completion_percent: number;
  status: ClientStatus;
  due_at: string | null;
  last_activity_at: string | null;
  program: {
    shifts: { id: string; name: string }[];
    pace: Program["pace"];
    window_days: number;
    fixed_due_at: string | null;
    /** The training package (short | full | week) and the minutes it asks of each person a year. */
    // Always set by clientSummaries; optional in the type so older fixtures and callers still fit.
    package?: { id: PackageId; name: string; minutes_per_person_per_year: { game: number; course: number } };
    add_ons?: { new_hire_shift: boolean; two_minute_drills: boolean };
    phishing_and_email_fraud?: "covered";
  };
  /** The client's own procedures ("Your playbook"), merged from the MSP's defaults and the client's overrides. Read-only. */
  playbook?: PlaybookJson;
};

export type PlaybookJson = {
  configured: boolean;
  company_name: string | null;
  has_logo: boolean;
  helpdesk: { name: string | null; phone: string | null; email: string | null; portal_url: string | null };
  report_phish: { method: "button" | "forward" | "call" | null; forward_to: string | null };
  payment_change_rule: string | null;
  visitor_rule: string | null;
  after_hours: { name: string | null; phone: string | null };
  /** Decisions the playbook speaks to in the game: phish, payment, visitor, mfa, usb, it. */
  covers: string[];
};

/** The API's shape for a merged playbook. Text values only; the logo itself is never sent. */
export function playbookJson(pb: Playbook): PlaybookJson {
  const n = (v: string) => v || null;
  return {
    configured: hasProcedures(pb),
    company_name: n(pb.companyName),
    has_logo: !!pb.logo,
    helpdesk: { name: n(pb.helpdeskName), phone: n(pb.helpdeskPhone), email: n(pb.helpdeskEmail), portal_url: n(pb.helpdeskPortal) },
    report_phish: { method: pb.phishMethod || null, forward_to: pb.phishMethod === "forward" ? n(forwardAddress(pb)) : null },
    payment_change_rule: n(pb.paymentRule),
    visitor_rule: n(pb.visitorRule),
    after_hours: { name: n(pb.afterHoursName), phone: n(pb.afterHoursPhone) },
    covers: coveredTopics(pb),
  };
}

/** Same rule as the partner dashboard's status pill (src/portal/Partner.tsx clientStatus). */
export function statusOf(o: { learners: number; completion: number; inProgress: number; dueAt: number | null }, now: number): ClientStatus {
  if (!o.learners) return "no_learners";
  if (o.completion >= 100) return "complete";
  if (o.dueAt !== null) {
    const days = Math.ceil((o.dueAt - now) / DAY);
    if (o.dueAt < now) return "overdue";
    if (days <= 3) return "due_soon";
  }
  if (o.inProgress > 0 || o.completion > 0) return "in_progress";
  return "not_started";
}

const IN = (n: number) => Array(n).fill("?").join(", ");

/**
 * Summaries for up to 100 orgs in a handful of queries (D1 allows 100 bound values per statement). Completion is
 * measured against each client's own program, and the due date is the program's due date for the earliest-enrolled
 * person, exactly as on the partner dashboard.
 */
export async function clientSummaries(db: D1Database, orgIds: string[], now = Date.now()): Promise<ClientSummary[]> {
  if (!orgIds.length) return [];
  if (orgIds.length > 100) throw new Error("Too many orgs at once");
  await ensureProgram(db);
  const ids = IN(orgIds.length);
  const [orgs, learners, finished, active, campaigns, starts] = await Promise.all([
    db.prepare(`SELECT id, partner_id, name, domain, created_at FROM orgs WHERE id IN (${ids})`).bind(...orgIds).all<OrgRow>(),
    db
      .prepare(`SELECT org_id, user_id, created_at FROM memberships WHERE role = 'learner' AND org_id IN (${ids})`)
      .bind(...orgIds)
      .all<{ org_id: string; user_id: string; created_at: number }>(),
    db.prepare(`SELECT DISTINCT org_id, user_id, shift FROM events WHERE kind = 'shift_complete' AND org_id IN (${ids})`).bind(...orgIds).all<{ org_id: string; user_id: string; shift: string }>(),
    db.prepare(`SELECT org_id, user_id, MAX(ts) AS last FROM events WHERE org_id IN (${ids}) GROUP BY org_id, user_id`).bind(...orgIds).all<{ org_id: string; user_id: string; last: number }>(),
    db
      .prepare(`SELECT id, org_id, shifts, due_at, pace, window_days, package, extras, created_at FROM campaigns WHERE shifts NOT LIKE '%track-%' AND org_id IN (${ids}) ORDER BY created_at DESC`)
      .bind(...orgIds)
      .all<CampaignRow & { org_id: string; created_at: number }>(),
    db
      .prepare(
        `SELECT a.org_id, MIN(a.created_at) AS first FROM assignments a JOIN campaigns c ON c.id = a.campaign_id
          WHERE c.shifts NOT LIKE '%track-%' AND a.org_id IN (${ids}) GROUP BY a.org_id`,
      )
      .bind(...orgIds)
      .all<{ org_id: string; first: number | null }>(),
  ]);
  const defaults = new Map<string | null, Program>();
  for (const o of orgs.results) if (!defaults.has(o.partner_id)) defaults.set(o.partner_id, await partnerDefault(db, o.partner_id));
  const mainBy = new Map<string, CampaignRow>();
  for (const c of campaigns.results) if (!mainBy.has(c.org_id)) mainBy.set(c.org_id, c);
  const firstBy = new Map(starts.results.map((r) => [r.org_id, r.first]));
  const doneBy = new Map<string, string[]>();
  for (const f of finished.results) {
    const k = `${f.org_id}|${f.user_id}`;
    doneBy.set(k, [...(doneBy.get(k) ?? []), f.shift]);
  }
  const lastBy = new Map(active.results.map((a) => [`${a.org_id}|${a.user_id}`, a.last]));

  const byId = new Map(orgs.results.map((o) => [o.id, o]));
  const playbooks = await playbooksForOrgs(db, orgs.results);
  return orgIds
    .map((id) => byId.get(id))
    .filter((o): o is OrgRow => !!o)
    .map((o) => {
      const program = fromRow(mainBy.get(o.id) ?? null, defaults.get(o.partner_id)!);
      const mine = learners.results.filter((l) => l.org_id === o.id);
      const people = mine.map((l) => l.user_id);
      const joined = new Map(mine.map((l) => [l.user_id, l.created_at]));
      let completed = 0;
      let inProgress = 0;
      let last = 0;
      for (const u of people) {
        const k = `${o.id}|${u}`;
        const seen = lastBy.get(k);
        if (seen) last = Math.max(last, seen);
        if (programDone(programFor(program, joined.get(u) ?? 0), doneBy.get(k) ?? [])) completed++;
        else if (seen) inProgress++;
      }
      const first = firstBy.get(o.id);
      const dueAt = first ? programDue(program, first) : null;
      const completion = people.length ? Math.round((completed / people.length) * 100) : 0;
      return {
        id: o.id,
        object: "client" as const,
        name: o.name,
        domain: o.domain,
        created_at: iso(o.created_at),
        active_learners: people.length,
        learners: { total: people.length, completed, in_progress: inProgress, not_started: people.length - completed - inProgress },
        completion_percent: completion,
        status: statusOf({ learners: people.length, completion, inProgress, dueAt }, now),
        due_at: iso(dueAt),
        last_activity_at: iso(last || null),
        program: {
          shifts: program.shifts.map((s) => ({ id: s, name: shiftName(s) })),
          pace: program.pace,
          window_days: program.windowDays,
          fixed_due_at: iso(program.dueAt ?? null),
          package: {
            id: program.package,
            name: packageDef(program.package).name,
            minutes_per_person_per_year: { game: programMinutes(program), course: programMinutes(program, "course") },
          },
          add_ons: { new_hire_shift: program.extras.newHire, two_minute_drills: program.extras.drills },
          phishing_and_email_fraud: "covered" as const,
        },
        playbook: playbookJson(playbooks.get(o.id) ?? EMPTY_PLAYBOOK),
      };
    });
}

/* ------------------------------------------------------------------ people and progress */

type ShiftState = "complete" | "in_progress" | "not_started";

export type Person = {
  id: string;
  object: "person";
  email: string;
  name: string | null;
  status: "complete" | "in_progress" | "not_started";
  enrolled_at: string | null;
  last_activity_at: string | null;
  score: number;
  shifts: { id: string; name: string; required: boolean; status: ShiftState }[];
  tracks: string[];
};

/** The org's learners with their status in every shift, using the portal's org view (permission-checked). */
export async function peopleOf(db: D1Database, access: Access, orgId: string): Promise<{ people: Person[]; program: Program }> {
  const d = await orgDetail(db, access, orgId);
  const people = d.learners
    .filter((l) => l.role === "learner")
    .map((l) => {
      // Their own program: with the new-hire shift if they joined since it was switched on.
      const mine = programFor(d.program, l.start);
      const required = new Set(mine.shifts);
      const state = (id: string): ShiftState => {
        const v = id === "monday" ? (l.monday === "Complete" ? "Complete" : l.monday === "In progress" ? "In progress" : undefined) : l.week[id];
        return v === "Complete" ? "complete" : v === "In progress" ? "in_progress" : "not_started";
      };
      const extra = Object.keys(l.week).filter((s) => !required.has(s));
      const shifts = [...mine.shifts, ...extra].map((id) => ({ id, name: shiftName(id), required: required.has(id), status: state(id) }));
      const req = shifts.filter((s) => s.required);
      const status: Person["status"] = req.length && req.every((s) => s.status === "complete") ? "complete" : shifts.some((s) => s.status !== "not_started") ? "in_progress" : "not_started";
      return {
        id: l.userId,
        object: "person" as const,
        email: l.email,
        name: l.displayName?.trim() || null,
        status,
        enrolled_at: iso(l.start),
        last_activity_at: iso(l.lastActive),
        score: l.score,
        shifts,
        tracks: l.tracks,
      };
    });
  return { people, program: d.program };
}

export function progressOf(people: Person[], program: Program) {
  const required = new Set(program.shifts);
  const ids = [...program.shifts, ...new Set(people.flatMap((p) => p.shifts.filter((s) => !required.has(s.id)).map((s) => s.id)))];
  const total = people.length;
  return {
    object: "progress" as const,
    learners: total,
    completed: people.filter((p) => p.status === "complete").length,
    shifts: ids.map((id) => {
      const states = people.map((p) => p.shifts.find((s) => s.id === id)?.status ?? "not_started");
      const completed = states.filter((s) => s === "complete").length;
      const inProgress = states.filter((s) => s === "in_progress").length;
      return {
        id,
        name: shiftName(id),
        required: required.has(id),
        completed,
        in_progress: inProgress,
        not_started: total - completed - inProgress,
        completion_percent: total ? Math.round((completed / total) * 100) : 0,
      };
    }),
  };
}

/* ------------------------------------------------------------------ usage (billing) */

/** Active learners per client right now: the same count seats are measured by (learner memberships). */
export async function usageOf(db: D1Database, orgIds: string[]) {
  if (!orgIds.length) return [];
  const ids = IN(orgIds.length);
  const [orgs, counts, started] = await Promise.all([
    db.prepare(`SELECT id, name FROM orgs WHERE id IN (${ids})`).bind(...orgIds).all<{ id: string; name: string }>(),
    db.prepare(`SELECT org_id, COUNT(*) AS n FROM memberships WHERE role = 'learner' AND org_id IN (${ids}) GROUP BY org_id`).bind(...orgIds).all<{ org_id: string; n: number }>(),
    db
      .prepare(
        `SELECT m.org_id, COUNT(DISTINCT m.user_id) AS n FROM memberships m JOIN events e ON e.user_id = m.user_id AND e.org_id = m.org_id
          WHERE m.role = 'learner' AND m.org_id IN (${ids}) GROUP BY m.org_id`,
      )
      .bind(...orgIds)
      .all<{ org_id: string; n: number }>(),
  ]);
  const n = new Map(counts.results.map((c) => [c.org_id, c.n]));
  const s = new Map(started.results.map((c) => [c.org_id, c.n]));
  const names = new Map(orgs.results.map((o) => [o.id, o.name]));
  return orgIds
    .filter((id) => names.has(id))
    .map((id) => ({ id, object: "client_usage" as const, client_id: id, name: names.get(id)!, active_learners: n.get(id) ?? 0, started_learners: s.get(id) ?? 0 }));
}

export async function totalLearners(db: D1Database, p: Principal): Promise<{ clients: number; active_learners: number }> {
  const sql =
    p.kind === "partner"
      ? "SELECT COUNT(DISTINCT o.id) AS clients, COUNT(m.id) AS learners FROM orgs o LEFT JOIN memberships m ON m.org_id = o.id AND m.role = 'learner' WHERE o.partner_id = ?"
      : "SELECT COUNT(DISTINCT o.id) AS clients, COUNT(m.id) AS learners FROM orgs o LEFT JOIN memberships m ON m.org_id = o.id AND m.role = 'learner' WHERE o.id = ?";
  const r = await db.prepare(sql).bind(p.id).first<{ clients: number; learners: number }>();
  return { clients: r?.clients ?? 0, active_learners: r?.learners ?? 0 };
}

export { iso };
