// All portal data access goes through here. Every tenant-owned read or write takes the caller's
// access context and checks it against the org or partner before touching the row.
import { getEnv, type D1Database } from "@/server/env";
import { newId, newToken, sha256 } from "@/server/crypto";
import {
  orgPlan,
  partnerPaid,
  pilotProblem,
  seatProblem,
  startClientPilot,
  startTrial,
} from "@/server/billing";
import { choiceOf, mondayScenarios } from "@/game/scenarios";
import { SHIFT_IDS, shiftById, weekChoiceOf } from "@/content/week";
import { SUNDAY_SORT } from "@/content/week/weekend";
import { missingDecisions, scoreSort } from "@/server/rules/completion";
import { shiftName } from "@/content/week/order";
import { DRILL_ID, EXPRESS_ID, EXPRESS_SCENARIOS, NEW_TEAM_PACKAGE, isPackage, scenarioInShift, type PackageId } from "@/content/week/packages";
import {
  cleanProgram,
  programFor,
  programDone,
  programDue as programDueAt,
  programLock,
  type Program,
} from "@/content/week/program";
import { learnerProgram, mainCampaign, orgProgram, partnerDefault } from "@/server/program";
import { ensurePilot, isBusinessEmail } from "@/server/pilot";
import { domainOf, outsideAdminDomain } from "@/server/rules/domains";

const now = () => Date.now();
const MAGIC_TTL = 15 * 60 * 1000;
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;

export const POINTS = { good: 100, missed: 0, complete: 50 } as const;
export const SHIFTS = ["monday"] as const;
export const TRACKS = ["track-admin", "track-finance", "track-helpdesk"] as const;
export type TrackId = (typeof TRACKS)[number];
const NOT_TRACK = "shifts NOT LIKE '%track-%'";

export type User = { id: string; email: string; name: string | null };
export type Role = "partner_admin" | "org_admin" | "learner";
export type Membership = {
  id: string;
  role: Role;
  org_id: string | null;
  partner_id: string | null;
  display_name: string | null;
  org_name: string | null;
  partner_name: string | null;
  org_partner_id: string | null;
};
export type Access = { user: User; memberships: Membership[] };

export class Forbidden extends Error {}

/* ------------------------------------------------------------------ users and auth */

export function normEmail(email: string): string | null {
  const e = email.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254 ? e : null;
}

export async function findUser(db: D1Database, email: string): Promise<User | null> {
  return db.prepare("SELECT id, email, name FROM users WHERE email = ?").bind(email).first<User>();
}

export async function findOrCreateUser(db: D1Database, email: string): Promise<User> {
  const existing = await db
    .prepare("SELECT id, email, name FROM users WHERE email = ?")
    .bind(email)
    .first<User>();
  if (existing) return existing;
  const user = { id: newId("u_"), email, name: null };
  await db
    .prepare("INSERT INTO users (id, email, name, created_at) VALUES (?, ?, NULL, ?)")
    .bind(user.id, email, now())
    .run();
  return user;
}

/** A one-time sign-in link. `membershipId`: the pending invite it accepts when used (invites only). */
export async function createMagicLink(
  db: D1Database,
  userId: string,
  next: string,
  membershipId: string | null = null,
): Promise<string> {
  const token = newToken();
  await db
    .prepare(
      "INSERT INTO magic_links (token_hash, user_id, next_path, expires_at, membership_id) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(await sha256(token), userId, next, now() + MAGIC_TTL, membershipId)
    .run();
  return token;
}

/**
 * A sign-in link for an email address. An existing user gets an ordinary magic link; an address with no account yet
 * gets a sign-in request, and its user row is created only when the link is actually used (so requests for random
 * addresses leave nothing behind). Returns the token and how many links for that address are still live.
 */
export async function createSignInLink(db: D1Database, email: string, next: string): Promise<{ token: string } | { tooMany: true }> {
  const user = await findUser(db, email);
  const live = user
    ? await db.prepare("SELECT COUNT(*) AS n FROM magic_links WHERE user_id = ? AND expires_at > ?").bind(user.id, now()).first<{ n: number }>()
    : await db.prepare("SELECT COUNT(*) AS n FROM signin_requests WHERE email = ? AND expires_at > ?").bind(email, now()).first<{ n: number }>();
  if ((live?.n ?? 0) >= 5) return { tooMany: true };
  if (user) return { token: await createMagicLink(db, user.id, next) };
  const token = newToken();
  await db
    .prepare("INSERT INTO signin_requests (token_hash, email, next_path, expires_at, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(await sha256(token), email, next, now() + MAGIC_TTL, now())
    .run();
  if (Math.random() < 0.05) await db.prepare("DELETE FROM signin_requests WHERE expires_at < ?").bind(now() - 86_400_000).run().catch(() => {});
  return { token };
}

type RequestRow = { email: string; next_path: string | null; expires_at: number; used_at: number | null };

async function peekSignInRequest(db: D1Database, token: string): Promise<RequestRow | null> {
  const row = await db
    .prepare("SELECT email, next_path, expires_at, used_at FROM signin_requests WHERE token_hash = ?")
    .bind(await sha256(token))
    .first<RequestRow>();
  return row && !row.used_at && row.expires_at >= now() ? row : null;
}

type MagicRow = { user_id: string; next_path: string | null; expires_at: number; used_at: number | null; membership_id: string | null };

/** The sign-in link behind a token, if still usable, without using it up (for the "Sign in as …?" page). */
export async function peekMagicLink(db: D1Database, token: string): Promise<{ userId: string; email: string; next: string } | null> {
  const row = await db
    .prepare(
      "SELECT l.user_id, l.next_path, l.expires_at, l.used_at, u.email FROM magic_links l JOIN users u ON u.id = l.user_id WHERE l.token_hash = ?",
    )
    .bind(await sha256(token))
    .first<MagicRow & { email: string }>();
  if (row && !row.used_at && row.expires_at >= now()) return { userId: row.user_id, email: row.email, next: row.next_path ?? "/portal" };
  const req = await peekSignInRequest(db, token);
  return req ? { userId: "", email: req.email, next: req.next_path ?? "/portal" } : null;
}

export async function consumeMagicLink(
  db: D1Database,
  token: string,
): Promise<{ userId: string; next: string; membershipId: string | null } | null> {
  const hash = await sha256(token);
  const row = await db
    .prepare("SELECT user_id, next_path, expires_at, used_at, membership_id FROM magic_links WHERE token_hash = ?")
    .bind(hash)
    .first<MagicRow>();
  if (!row) {
    // A first sign-in: the account is created now that the link has been used.
    const req = await peekSignInRequest(db, token);
    if (!req) return null;
    const used = await db.prepare("UPDATE signin_requests SET used_at = ? WHERE token_hash = ? AND used_at IS NULL").bind(now(), hash).run();
    if (!used.meta?.changes) return null;
    const user = await findOrCreateUser(db, req.email);
    return { userId: user.id, next: req.next_path ?? "/portal", membershipId: null };
  }
  if (row.used_at || row.expires_at < now()) return null;
  const res = await db
    .prepare("UPDATE magic_links SET used_at = ? WHERE token_hash = ? AND used_at IS NULL")
    .bind(now(), hash)
    .run();
  if (!res.meta?.changes) return null;
  return { userId: row.user_id, next: row.next_path ?? "/portal", membershipId: row.membership_id };
}

export async function createSession(
  db: D1Database,
  userId: string,
): Promise<{ token: string; maxAge: number }> {
  const token = newToken();
  await db
    .prepare(
      "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
    )
    .bind(await sha256(token), userId, now(), now() + SESSION_TTL)
    .run();
  return { token, maxAge: Math.floor(SESSION_TTL / 1000) };
}

export async function sessionUser(
  db: D1Database,
  token: string,
): Promise<(User & { startedAt: number }) | null> {
  const row = await db
    .prepare(
      "SELECT u.id, u.email, u.name, s.created_at AS started_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
    )
    .bind(await sha256(token), now())
    .first<User & { started_at: number }>();
  return row ? { id: row.id, email: row.email, name: row.name, startedAt: row.started_at } : null;
}

/** How long a sign-in lasts depends on what it can do: learners 30 days, admins 7, the owner 12 hours. */
export const SESSION_LIMIT = {
  learner: SESSION_TTL,
  admin: 7 * 24 * 60 * 60 * 1000,
  owner: 12 * 60 * 60 * 1000,
} as const;

export async function deleteSession(db: D1Database, token: string): Promise<void> {
  await db
    .prepare("DELETE FROM sessions WHERE token_hash = ?")
    .bind(await sha256(token))
    .run();
}

export async function loadAccess(db: D1Database, user: User): Promise<Access> {
  const { results } = await db
    .prepare(
      `SELECT m.id, m.role, m.org_id, m.partner_id, m.display_name,
              o.name AS org_name, o.partner_id AS org_partner_id, p.name AS partner_name
         FROM memberships m
         LEFT JOIN orgs o ON o.id = m.org_id
         LEFT JOIN partners p ON p.id = m.partner_id
        WHERE m.user_id = ? AND m.status = 'active'
        ORDER BY m.created_at`,
    )
    .bind(user.id)
    .all<Membership>();
  return { user, memberships: results };
}

/* ------------------------------------------------------------------ permission checks */

function partnerIds(a: Access, role: Role = "partner_admin") {
  return a.memberships
    .filter((m) => m.role === role && m.partner_id)
    .map((m) => m.partner_id as string);
}

async function orgRow(db: D1Database, orgId: string) {
  return db
    .prepare("SELECT id, partner_id, name, domain, leaderboard_enabled FROM orgs WHERE id = ?")
    .bind(orgId)
    .first<{
      id: string;
      partner_id: string | null;
      name: string;
      domain: string | null;
      leaderboard_enabled: number;
    }>();
}

/** Admin of the org directly, or a partner admin of the partner that owns it. */
export async function assertOrgAdmin(db: D1Database, a: Access, orgId: string) {
  const org = await orgRow(db, orgId);
  if (!org) throw new Forbidden("Org not found");
  const direct = a.memberships.some((m) => m.role === "org_admin" && m.org_id === orgId);
  const viaPartner = org.partner_id !== null && partnerIds(a).includes(org.partner_id);
  if (!direct && !viaPartner) throw new Forbidden("Not an admin of this org");
  return org;
}

export async function assertOrgMember(db: D1Database, a: Access, orgId: string) {
  const org = await orgRow(db, orgId);
  if (!org) throw new Forbidden("Org not found");
  const member = a.memberships.some((m) => m.org_id === orgId);
  const viaPartner = org.partner_id !== null && partnerIds(a).includes(org.partner_id);
  if (!member && !viaPartner) throw new Forbidden("Not a member of this org");
  return {
    org,
    isAdmin: viaPartner || a.memberships.some((m) => m.role === "org_admin" && m.org_id === orgId),
  };
}

export function assertPartnerAdmin(a: Access, partnerId: string) {
  if (!partnerIds(a).includes(partnerId)) throw new Forbidden("Not an admin of this partner");
}

/** The default org for a learner's screens (their first active learner membership). Events name their org explicitly. */
export function homeOrg(a: Access): string | null {
  return (
    a.memberships.find((m) => m.org_id && m.role === "learner")?.org_id ??
    a.memberships.find((m) => m.org_id)?.org_id ??
    null
  );
}

/* ------------------------------------------------------------------ tenants */

export async function createPartner(db: D1Database, a: Access, name: string) {
  const id = newId("p_");
  await db.batch([
    db
      .prepare("INSERT INTO partners (id, name, created_at) VALUES (?, ?, ?)")
      .bind(id, name, now()),
    db
      .prepare(
        "INSERT INTO memberships (id, user_id, partner_id, role, created_at) VALUES (?, ?, ?, 'partner_admin', ?)",
      )
      .bind(newId("m_"), a.user.id, id, now()),
  ]);
  return { id, name };
}

/** A direct customer (creator becomes its admin), or a client org under a partner the caller administers. */
/** New workspaces one person may create in a day (self-serve and MSP clients together). */
export const ORGS_PER_USER_PER_DAY = 5;

export async function createOrg(
  db: D1Database,
  a: Access,
  input: { name: string; domain?: string | null; partnerId?: string | null; package?: PackageId | null },
) {
  if (input.partnerId) assertPartnerAdmin(a, input.partnerId);
  // One self-serve trial per person: someone who already runs an unpaid self-serve workspace uses that one.
  if (!input.partnerId) {
    const { results: mine } = await db
      .prepare(
        "SELECT m.org_id FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = ? AND m.role = 'org_admin' AND o.partner_id IS NULL",
      )
      .bind(a.user.id)
      .all<{ org_id: string }>();
    for (const m of mine) {
      const p = await orgPlan(db, m.org_id);
      if (p.plan === "trial")
        throw new Forbidden("You already have a free trial workspace. Choose a plan there to add another, or keep using it.");
    }
  }
  const { take } = await import("@/server/ratelimit");
  if ((await take(db, [{ key: `org:create:${a.user.id}`, limit: ORGS_PER_USER_PER_DAY, seconds: 86400 }])) !== null)
    throw new Forbidden(`You can create up to ${ORGS_PER_USER_PER_DAY} workspaces a day. Try again tomorrow, or email hello@dryruncyber.com.`);
  // An MSP that isn't paying yet gets a few free client pilots (the Founding Partner Pilot), then starts its plan.
  const pilot = input.partnerId ? await pilotProblem(db, input.partnerId) : null;
  if (pilot) throw new Forbidden(pilot);
  const pilotNeeded = !!input.partnerId && !(await partnerPaid(db, input.partnerId));
  // Pilot invites only go to the client's own company addresses, so the domain is needed up front.
  if (pilotNeeded) {
    const domain = (input.domain ?? "").toLowerCase();
    if (!domain || !domain.includes(".") || !isBusinessEmail(`x@${domain}`))
      throw new Forbidden(
        "Add the client's email domain (like kittredgefreight.com). During the pilot, invites go only to addresses at that domain.",
      );
    input = { ...input, domain };
  }
  const id = newId("o_");
  const stmts = [
    db
      .prepare("INSERT INTO orgs (id, partner_id, name, domain, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(id, input.partnerId ?? null, input.name, input.domain ?? null, now()),
  ];
  if (!input.partnerId) {
    stmts.push(
      db
        .prepare(
          "INSERT INTO memberships (id, user_id, org_id, role, created_at) VALUES (?, ?, ?, 'org_admin', ?)",
        )
        .bind(newId("m_"), a.user.id, id, now()),
    );
  }
  await db.batch(stmts);
  // A company signing itself up starts on a trial; MSP client orgs are billed through the partner, or start as a
  // free 30-day pilot while the MSP isn't paying yet.
  if (!input.partnerId) await startTrial(db, id);
  else if (pilotNeeded) await startClientPilot(db, id);
  // A team signing itself up starts on the package it picked (Full Shift unless it chose). MSP clients start on
  // their partner's default, read lazily, so nothing is written for them here.
  if (!input.partnerId) await writeProgram(db, id, cleanProgram({ package: isPackage(input.package) ? input.package : NEW_TEAM_PACKAGE }));
  // An MSP can pick a package for a client as it adds it; otherwise the client follows the MSP's default.
  else if (isPackage(input.package)) await writeProgram(db, id, cleanProgram({ ...(await partnerDefault(db, input.partnerId)), package: input.package }));
  return { id, name: input.name };
}

export async function partnerOverview(db: D1Database, a: Access, partnerId: string) {
  assertPartnerAdmin(a, partnerId);
  const { results: orgs } = await db
    .prepare("SELECT id, name, domain, created_at FROM orgs WHERE partner_id = ? ORDER BY name")
    .bind(partnerId)
    .all<{ id: string; name: string; domain: string | null; created_at: number }>();
  const { results: people } = await db
    .prepare(
      `SELECT m.org_id, m.user_id, m.created_at FROM memberships m JOIN orgs o ON o.id = m.org_id
        WHERE o.partner_id = ? AND m.role = 'learner'`,
    )
    .bind(partnerId)
    .all<{ org_id: string; user_id: string; created_at: number }>();
  const { results: events } = await db
    .prepare(
      `SELECT e.org_id, e.user_id, e.run_id, e.kind, e.points, e.ts FROM events e JOIN orgs o ON o.id = e.org_id
        WHERE o.partner_id = ? AND e.shift = 'monday'`,
    )
    .bind(partnerId)
    .all<EventLite & { org_id: string }>();
  // Completion means finishing everything in the client's program, not just Monday.
  const { results: finishedRows } = await db
    .prepare(
      `SELECT DISTINCT e.org_id, e.user_id, e.shift FROM events e JOIN orgs o ON o.id = e.org_id
        WHERE o.partner_id = ? AND e.kind = 'shift_complete'`,
    )
    .bind(partnerId)
    .all<{ org_id: string; user_id: string; shift: string }>();
  const finishedBy = new Map<string, string[]>();
  for (const r of finishedRows)
    finishedBy.set(r.user_id, [...(finishedBy.get(r.user_id) ?? []), r.shift]);
  const programs = new Map<string, Program>();
  for (const o of orgs) programs.set(o.id, await orgProgram(db, o.id));
  const { results: starts } = await db
    .prepare(
      `SELECT a.org_id, MIN(a.created_at) AS first FROM assignments a JOIN campaigns c ON c.id = a.campaign_id JOIN orgs o ON o.id = a.org_id
        WHERE o.partner_id = ? AND c.shifts NOT LIKE '%track-%' GROUP BY a.org_id`,
    )
    .bind(partnerId)
    .all<{ org_id: string; first: number | null }>();
  const firstBy = new Map(starts.map((r) => [r.org_id, r.first]));
  return orgs.map((o) => {
    const mine = people.filter((p) => p.org_id === o.id);
    const learnerIds = mine.map((p) => p.user_id);
    const joined = new Map(mine.map((p) => [p.user_id, p.created_at]));
    const best = scoreRuns(events.filter((e) => e.org_id === o.id));
    const program = programs.get(o.id)!;
    let completed = 0;
    let inProgress = 0;
    let scoreSum = 0;
    let scored = 0;
    let lastActive = 0;
    for (const id of learnerIds) {
      const b = best.get(id);
      const finished = finishedBy.get(id) ?? [];
      // With the new-hire add-on, people enrolled since it was switched on also owe the new-hire shift.
      if (programDone(programFor(program, joined.get(id) ?? 0), finished)) completed++;
      else if (b || finished.length) inProgress++;
      if (!b) continue;
      scoreSum += b.score;
      scored++;
      lastActive = Math.max(lastActive, b.last);
    }
    // The program's due date for the earliest-enrolled person: the date a client is measured against.
    const first = firstBy.get(o.id);
    const dueAt = first ? programDueAt(program, first) : null;
    const learners = learnerIds.length;
    return {
      ...o,
      learners,
      completed,
      inProgress,
      notStarted: learners - completed - inProgress,
      completion: learners ? Math.round((completed / learners) * 100) : 0,
      avgScore: scored ? Math.round(scoreSum / scored) : null,
      lastActive: lastActive || null,
      dueAt,
      programShifts: program.shifts.length,
      package: program.package,
    };
  });
}

/** Recent decisions and finished shifts, newest first, for a partner (all clients) or one org. */
export async function activity(
  db: D1Database,
  a: Access,
  scope: { partnerId?: string | null; orgId?: string | null },
) {
  let where: string;
  let bind: string;
  if (scope.partnerId) {
    assertPartnerAdmin(a, scope.partnerId);
    where = "o.partner_id = ?";
    bind = scope.partnerId;
  } else if (scope.orgId) {
    await assertOrgAdmin(db, a, scope.orgId);
    where = "e.org_id = ?";
    bind = scope.orgId;
  } else throw new Forbidden("Scope required");
  const { results } = await db
    .prepare(
      `SELECT e.id, e.kind, e.shift, e.scenario_id, e.good, e.ts, o.id AS org_id, o.name AS org_name, u.email, m.display_name
         FROM events e
         JOIN orgs o ON o.id = e.org_id
         JOIN users u ON u.id = e.user_id
         LEFT JOIN memberships m ON m.user_id = e.user_id AND m.org_id = e.org_id AND m.role = 'learner'
        WHERE ${where}
        ORDER BY e.ts DESC LIMIT 14`,
    )
    .bind(bind)
    .all<{
      id: string;
      kind: string;
      shift: string | null;
      scenario_id: string | null;
      good: number | null;
      ts: number;
      org_id: string;
      org_name: string;
      email: string;
      display_name: string | null;
    }>();
  return results.map((r) => ({
    id: r.id,
    kind: r.kind,
    shift: r.shift ?? "monday",
    scenarioId: r.scenario_id,
    good: r.good === null ? null : !!r.good,
    ts: r.ts,
    orgId: r.org_id,
    orgName: r.org_name,
    who: r.display_name?.trim() || r.email,
  }));
}

/* ------------------------------------------------------------------ learners, campaigns, settings */

type EventLite = { user_id: string; run_id: string; kind: string; points: number; ts: number };

function scoreRuns(events: EventLite[]) {
  const runs = new Map<string, { user: string; points: number; complete: boolean; last: number }>();
  for (const e of events) {
    const key = `${e.user_id}|${e.run_id}`;
    const r = runs.get(key) ?? { user: e.user_id, points: 0, complete: false, last: 0 };
    r.points += e.points;
    if (e.kind === "shift_complete") r.complete = true;
    r.last = Math.max(r.last, e.ts);
    runs.set(key, r);
  }
  const best = new Map<
    string,
    { score: number; status: "In progress" | "Complete"; last: number }
  >();
  for (const r of runs.values()) {
    const prev = best.get(r.user);
    const status = r.complete || prev?.status === "Complete" ? "Complete" : "In progress";
    best.set(r.user, {
      score: Math.max(prev?.score ?? 0, r.points),
      status,
      last: Math.max(prev?.last ?? 0, r.last),
    });
  }
  return best;
}

export async function orgDetail(db: D1Database, a: Access, orgId: string) {
  const org = await assertOrgAdmin(db, a, orgId);
  const { results: people } = await db
    .prepare(
      `SELECT u.id AS user_id, u.email, m.display_name, m.role, m.created_at, m.status
         FROM memberships m JOIN users u ON u.id = m.user_id
        WHERE m.org_id = ? ORDER BY m.created_at`,
    )
    .bind(orgId)
    .all<{
      user_id: string;
      email: string;
      display_name: string | null;
      role: Role;
      created_at: number;
      status: string;
    }>();
  const { results: allEvents } = await db
    .prepare("SELECT user_id, run_id, kind, points, ts, shift FROM events WHERE org_id = ?")
    .bind(orgId)
    .all<EventLite & { shift: string }>();
  const best = scoreRuns(allEvents.filter((e) => e.shift === "monday"));
  const week = new Map<string, Record<string, "Complete" | "In progress">>();
  for (const e of allEvents) {
    // Monday's record lives apart; reminders and two-minute drills are single decisions, not shifts.
    if (e.shift === "monday" || e.shift === "reminder" || e.shift === DRILL_ID) continue;
    const rec = week.get(e.user_id) ?? {};
    if (e.kind === "shift_complete") rec[e.shift] = "Complete";
    else rec[e.shift] ??= "In progress";
    week.set(e.user_id, rec);
  }
  // Time on the decisions vs. exploring, from each learner's latest completion of every shift.
  const { results: doneRows } = await db
    .prepare(
      "SELECT user_id, shift, xapi, ts FROM events WHERE org_id = ? AND kind = 'shift_complete' ORDER BY ts",
    )
    .bind(orgId)
    .all<{ user_id: string; shift: string; xapi: string; ts: number }>();
  const latest = new Map<string, { onTask: number; exploring: number }>();
  for (const r of doneRows) {
    try {
      const ext = (JSON.parse(r.xapi) as { result?: { extensions?: Record<string, number> } })
        .result?.extensions;
      if (!ext) continue;
      latest.set(`${r.user_id}|${r.shift}`, {
        onTask: Number(ext["https://dryruncyber.com/xapi/on-task-seconds"]) || 0,
        exploring: Number(ext["https://dryruncyber.com/xapi/exploring-seconds"]) || 0,
      });
    } catch {
      /* older statements carry no timing */
    }
  }
  const timeBy = new Map<string, { onTask: number; exploring: number }>();
  for (const [key, t] of latest) {
    const user = key.split("|")[0];
    const sum = timeBy.get(user) ?? { onTask: 0, exploring: 0 };
    sum.onTask += t.onTask;
    sum.exploring += t.exploring;
    timeBy.set(user, sum);
  }
  const drills = new Map<string, number>();
  for (const e of allEvents) if (e.shift === DRILL_ID && e.kind === "decision") drills.set(e.user_id, (drills.get(e.user_id) ?? 0) + 1);
  const lastReminder = new Map<string, number>();
  for (const e of allEvents)
    if (e.shift === "reminder")
      lastReminder.set(e.user_id, Math.max(lastReminder.get(e.user_id) ?? 0, e.ts));
  const { results: trackRows } = await db
    .prepare(
      `SELECT a.user_id, c.shifts FROM assignments a JOIN campaigns c ON c.id = a.campaign_id
        WHERE a.org_id = ? AND c.shifts LIKE '%track-%'`,
    )
    .bind(orgId)
    .all<{ user_id: string; shifts: string }>();
  const tracksBy = new Map<string, string[]>();
  for (const r of trackRows)
    tracksBy.set(r.user_id, [
      ...(tracksBy.get(r.user_id) ?? []),
      ...(JSON.parse(r.shifts) as string[]),
    ]);
  const { results: perScenario } = await db
    .prepare(
      `SELECT scenario_id, SUM(good) AS good, COUNT(*) AS total FROM events
        WHERE org_id = ? AND kind = 'decision' AND scenario_id IS NOT NULL GROUP BY scenario_id`,
    )
    .bind(orgId)
    .all<{ scenario_id: string; good: number; total: number }>();
  const campaign = await mainCampaign(db, orgId);
  const program = await orgProgram(db, orgId);
  const { results: assignedRows } = campaign
    ? await db
        .prepare("SELECT user_id, created_at FROM assignments WHERE campaign_id = ?")
        .bind(campaign.id)
        .all<{ user_id: string; created_at: number }>()
    : { results: [] as { user_id: string; created_at: number }[] };
  const startBy = new Map(assignedRows.map((r) => [r.user_id, r.created_at]));
  const learners = people.map((p) => {
    const b = best.get(p.user_id);
    return {
      userId: p.user_id,
      email: p.email,
      displayName: p.display_name,
      role: p.role,
      /** Invited, but the person (who already had an account) hasn't accepted yet. */
      pending: p.status === "pending",
      monday: b?.status ?? "Not started",
      score: b?.score ?? 0,
      lastActive: b?.last ?? null,
      week: week.get(p.user_id) ?? {},
      tracks: tracksBy.get(p.user_id) ?? [],
      lastReminder: lastReminder.get(p.user_id) ?? null,
      drills: drills.get(p.user_id) ?? 0,
      time: timeBy.get(p.user_id) ?? null,
      // When this person's program clock started (their schedule and due dates count from here).
      start: startBy.get(p.user_id) ?? p.created_at,
    };
  });
  return {
    org: {
      id: org.id,
      name: org.name,
      domain: org.domain,
      partnerId: org.partner_id,
      leaderboardEnabled: !!org.leaderboard_enabled,
    },
    learners,
    campaign: campaign
      ? {
          id: campaign.id,
          name: "Training program",
          shifts: program.shifts,
          dueAt: campaign.due_at,
        }
      : null,
    program,
    programSet: !!campaign?.pace,
    scenarios: perScenario.map((r) => ({ id: r.scenario_id, good: r.good, total: r.total })),
  };
}

/** New invites a not-yet-paying MSP can add across all its workspaces in 24 hours. */
const UNPAID_INVITES_PER_DAY = 40;

/**
 * Free seats under a Founding Partner Pilot MSP that isn't paying yet (its own team's seats and client pilots) only go to addresses at the
 * workspace's own email domain, and only so many a day. It keeps the free tier from being a way to email strangers.
 */
async function unpaidPartnerInviteCheck(db: D1Database, orgId: string, emails: string[]) {
  const org = await db
    .prepare("SELECT partner_id, domain FROM orgs WHERE id = ?")
    .bind(orgId)
    .first<{ partner_id: string | null; domain: string | null }>();
  if (!org?.partner_id || (await partnerPaid(db, org.partner_id))) return;
  // Only Founding Partner Pilot MSPs; partners set up by hand before the pilot (and paying ones) are untouched.
  await ensurePilot(db);
  if (
    !(await db
      .prepare("SELECT 1 AS ok FROM founding_partners WHERE partner_id = ?")
      .bind(org.partner_id)
      .first())
  )
    return;
  const domain = (org.domain ?? "").toLowerCase();
  if (!domain)
    throw new Forbidden(
      "Set this workspace's email domain first. Until your partner plan starts, invites go only to addresses at that domain.",
    );
  const outside = emails.filter((e) => {
    const d = e.split("@")[1]?.toLowerCase() ?? "";
    return d !== domain && !d.endsWith(`.${domain}`);
  });
  if (outside.length)
    throw new Forbidden(
      `Until your partner plan starts, invites here go only to @${domain} addresses. Not sent: ${outside.slice(0, 3).join(", ")}${outside.length > 3 ? ` and ${outside.length - 3} more` : ""}.`,
    );
  const row = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE o.partner_id = ? AND m.role = 'learner' AND m.created_at > ?",
    )
    .bind(org.partner_id, now() - 86_400_000)
    .first<{ n: number }>();
  if ((row?.n ?? 0) + emails.length > UNPAID_INVITES_PER_DAY)
    throw new Forbidden(
      `During the pilot you can invite up to ${UNPAID_INVITES_PER_DAY} people a day. Try the rest tomorrow, or reply to your welcome email and I'll lift it.`,
    );
}

/**
 * A self-serve workspace that hasn't paid (a trial, or one whose trial ended) only invites colleagues: addresses at
 * the inviting admin's own email domain. The same rule unpaid Founding Partner MSPs already follow. Paid workspaces,
 * and workspaces made before billing (no plan on file), are untouched.
 */
async function unpaidDirectInviteCheck(db: D1Database, a: Access, orgId: string, emails: string[]) {
  const org = await db.prepare("SELECT partner_id FROM orgs WHERE id = ?").bind(orgId).first<{ partner_id: string | null }>();
  if (!org || org.partner_id) return;
  const plan = await orgPlan(db, orgId);
  if (plan.plan === null || (plan.active && plan.plan !== "trial")) return;
  const outside = outsideAdminDomain(a.user.email, emails);
  if (!outside.length) return;
  const own = domainOf(a.user.email);
  throw new Forbidden(
    isBusinessEmail(a.user.email)
      ? `Until you choose a plan, invites go only to @${own} addresses. Not sent: ${outside.slice(0, 3).join(", ")}${outside.length > 3 ? ` and ${outside.length - 3} more` : ""}.`
      : "You signed up with a personal email, so until you choose a plan you can only add yourself. Sign up with your work email to invite colleagues.",
  );
}

/** Adds learners (creating user records as needed). Returns the users that are new to this org. */
export async function addLearners(db: D1Database, a: Access, orgId: string, emails: string[]) {
  await assertOrgAdmin(db, a, orgId);
  await unpaidPartnerInviteCheck(db, orgId, emails);
  await unpaidDirectInviteCheck(db, a, orgId, emails);
  let fresh = 0;
  for (const email of emails) {
    const hit = await db
      .prepare(
        "SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = ? AND m.org_id = ? AND m.role = 'learner'",
      )
      .bind(email, orgId)
      .first();
    if (!hit) fresh += 1;
  }
  const problem = await seatProblem(db, orgId, fresh);
  if (problem) throw new Forbidden(problem);
  // Someone who already has an account joins only with their consent: their membership waits ("pending") until they
  // sign in through this invite's link or accept it in the portal. A brand-new address has nothing elsewhere to
  // protect, so it starts active.
  const added: (User & { membershipId: string; pending: boolean })[] = [];
  const already: string[] = [];
  for (const email of emails) {
    const existed = await findUser(db, email);
    const user = existed ?? (await findOrCreateUser(db, email));
    const exists = await db
      .prepare("SELECT id FROM memberships WHERE user_id = ? AND org_id = ? AND role = 'learner'")
      .bind(user.id, orgId)
      .first();
    if (exists) {
      already.push(email);
      continue;
    }
    const membershipId = newId("m_");
    const pending = !!existed;
    await db
      .prepare(
        "INSERT INTO memberships (id, user_id, org_id, role, created_at, status) VALUES (?, ?, ?, 'learner', ?, ?)",
      )
      .bind(membershipId, user.id, orgId, now(), pending ? "pending" : "active")
      .run();
    added.push({ ...user, membershipId, pending });
  }
  const active = added.filter((u) => !u.pending);
  // New people join the org's program straight away (the partner's default if the org hasn't set one), so their
  // schedule starts the day they're invited.
  const campaign =
    (await mainCampaign(db, orgId)) ?? (await writeProgram(db, orgId, await orgProgram(db, orgId)));
  if (campaign) {
    for (const u of active) {
      await db
        .prepare(
          "INSERT OR IGNORE INTO assignments (id, org_id, campaign_id, user_id, invited_at, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(newId("as_"), orgId, campaign.id, u.id, now(), now())
        .run();
    }
  }
  // Webhooks (learner.enrolled, feeds PSA billing counts) for memberships that are active now; pending ones are
  // announced when accepted (activateMembership). Loaded lazily: the API modules import this file.
  if (active.length) {
    const { learnersEnrolled } = await import("@/server/api/events");
    await learnersEnrolled(db, await getEnv(), orgId, active.map((u) => ({ id: u.id, email: u.email })));
  }
  return { added, already };
}

/**
 * The person accepts a pending invite (by signing in through its link, or in the portal): the membership becomes
 * active, their program clock starts, and learner.enrolled goes out. Only their own membership, only once.
 */
export async function activateMembership(db: D1Database, userId: string, membershipId: string): Promise<boolean> {
  const m = await db
    .prepare("SELECT id, org_id, role FROM memberships WHERE id = ? AND user_id = ? AND status = 'pending'")
    .bind(membershipId, userId)
    .first<{ id: string; org_id: string | null; role: string }>();
  if (!m) return false;
  const res = await db.prepare("UPDATE memberships SET status = 'active' WHERE id = ? AND status = 'pending'").bind(m.id).run();
  if (!res.meta?.changes || !m.org_id) return !!res.meta?.changes;
  const campaign = (await mainCampaign(db, m.org_id)) ?? (await writeProgram(db, m.org_id, await orgProgram(db, m.org_id)));
  if (campaign)
    await db
      .prepare("INSERT OR IGNORE INTO assignments (id, org_id, campaign_id, user_id, invited_at, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(newId("as_"), m.org_id, campaign.id, userId, now(), now())
      .run();
  const who = await db.prepare("SELECT email FROM users WHERE id = ?").bind(userId).first<{ email: string }>();
  const { learnersEnrolled } = await import("@/server/api/events");
  await learnersEnrolled(db, await getEnv(), m.org_id, [{ id: userId, email: who?.email ?? "" }]);
  return true;
}

/** A person's own learner memberships (active and pending), for "Your organizations". */
export async function myOrgs(db: D1Database, userId: string) {
  const { results } = await db
    .prepare(
      `SELECT m.id, m.org_id, m.status, m.created_at, o.name AS org_name, p.name AS partner_name
         FROM memberships m JOIN orgs o ON o.id = m.org_id LEFT JOIN partners p ON p.id = o.partner_id
        WHERE m.user_id = ? AND m.role = 'learner' ORDER BY m.created_at`,
    )
    .bind(userId)
    .all<{ id: string; org_id: string; status: string; created_at: number; org_name: string; partner_name: string | null }>();
  return results.map((r) => ({
    membershipId: r.id,
    orgId: r.org_id,
    orgName: r.org_name,
    partnerName: r.partner_name,
    status: r.status === "pending" ? ("pending" as const) : ("active" as const),
    since: r.created_at,
  }));
}

/** Leave an org as a learner (or decline its invite). The decision log it already holds stays with that org. */
export async function leaveOrg(db: D1Database, userId: string, membershipId: string) {
  const m = await db
    .prepare("SELECT id, org_id, status FROM memberships WHERE id = ? AND user_id = ? AND role = 'learner'")
    .bind(membershipId, userId)
    .first<{ id: string; org_id: string; status: string }>();
  if (!m) throw new Forbidden("That membership isn't yours.");
  await db.batch([
    db.prepare("DELETE FROM memberships WHERE id = ?").bind(m.id),
    db.prepare("DELETE FROM assignments WHERE org_id = ? AND user_id = ?").bind(m.org_id, userId),
  ]);
  if (m.status === "active") {
    const who = await db.prepare("SELECT email FROM users WHERE id = ?").bind(userId).first<{ email: string }>();
    const { learnerRemoved } = await import("@/server/api/events");
    await learnerRemoved(db, await getEnv(), m.org_id, { id: userId, email: who?.email ?? null });
  }
  return { ok: true };
}

/** Saves an org's program on its main campaign (creating it if needed). */
async function writeProgram(db: D1Database, orgId: string, p: Program): Promise<{ id: string }> {
  const existing = await mainCampaign(db, orgId);
  const before = existing ? fromRowSafe(existing) : null;
  const c = cleanProgram({ ...p, extras: withNewHireSince(p.extras, before?.extras) });
  if (existing) {
    await db
      .prepare(
        "UPDATE campaigns SET name = 'Training program', shifts = ?, pace = ?, window_days = ?, due_at = ?, package = ?, extras = ? WHERE id = ? AND org_id = ?",
      )
      .bind(JSON.stringify(c.shifts), c.pace, c.windowDays, c.dueAt ?? null, c.package, JSON.stringify(c.extras), existing.id, orgId)
      .run();
    return { id: existing.id };
  }
  const id = newId("c_");
  await db
    .prepare(
      "INSERT INTO campaigns (id, org_id, name, shifts, due_at, pace, window_days, package, extras, created_at) VALUES (?, ?, 'Training program', ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(id, orgId, JSON.stringify(c.shifts), c.dueAt ?? null, c.pace, c.windowDays, c.package, JSON.stringify(c.extras), now())
    .run();
  return { id };
}

function fromRowSafe(r: Awaited<ReturnType<typeof mainCampaign>>): Program | null {
  try {
    return r?.pace ? cleanProgram({ package: isPackage(r.package) ? r.package : undefined, extras: r.extras ? JSON.parse(r.extras) : undefined }) : null;
  } catch {
    return null;
  }
}

/** The new-hire shift is for people enrolled after it was switched on: stamp when it went on, keep the stamp after. */
function withNewHireSince(next: Program["extras"] | undefined, prev: Program["extras"] | undefined): Program["extras"] {
  const e = { newHire: !!next?.newHire, drills: !!next?.drills, newHireSince: null as number | null };
  if (e.newHire) e.newHireSince = prev?.newHire && prev.newHireSince ? prev.newHireSince : now();
  return e;
}

/** Sets the org's training program (what's required and how fast) and assigns every current learner. */
export async function setCampaign(db: D1Database, a: Access, orgId: string, program: Program) {
  await assertOrgAdmin(db, a, orgId);
  const campaign = await writeProgram(db, orgId, program);
  const { results } = await db
    .prepare("SELECT user_id FROM memberships WHERE org_id = ? AND role = 'learner'")
    .bind(orgId)
    .all<{ user_id: string }>();
  for (const r of results) {
    await db
      .prepare(
        "INSERT OR IGNORE INTO assignments (id, org_id, campaign_id, user_id, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(newId("as_"), orgId, campaign.id, r.user_id, now())
      .run();
  }
  return campaign;
}

const TRACK_NAME: Record<TrackId, string> = {
  "track-admin": "Track: Admins",
  "track-finance": "Track: Finance",
  "track-helpdesk": "Track: Help desk",
};

/** Assign or remove a role track for one learner. Each track is its own campaign, so records stay separate. */
export async function setTrack(
  db: D1Database,
  a: Access,
  orgId: string,
  userId: string,
  track: TrackId,
  on: boolean,
) {
  await assertOrgAdmin(db, a, orgId);
  if (!TRACKS.includes(track)) throw new Forbidden("Unknown track");
  const member = await db
    .prepare("SELECT id FROM memberships WHERE org_id = ? AND user_id = ? AND role = 'learner'")
    .bind(orgId, userId)
    .first();
  if (!member) throw new Forbidden("Not a learner in this org");
  let campaign = await db
    .prepare("SELECT id FROM campaigns WHERE org_id = ? AND shifts = ? LIMIT 1")
    .bind(orgId, JSON.stringify([track]))
    .first<{ id: string }>();
  if (!campaign) {
    if (!on) return { ok: true };
    campaign = { id: newId("c_") };
    await db
      .prepare(
        "INSERT INTO campaigns (id, org_id, name, shifts, due_at, created_at) VALUES (?, ?, ?, ?, NULL, ?)",
      )
      .bind(campaign.id, orgId, TRACK_NAME[track], JSON.stringify([track]), now())
      .run();
  }
  if (on) {
    await db
      .prepare(
        "INSERT OR IGNORE INTO assignments (id, org_id, campaign_id, user_id, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(newId("as_"), orgId, campaign.id, userId, now())
      .run();
  } else {
    await db
      .prepare("DELETE FROM assignments WHERE campaign_id = ? AND user_id = ? AND org_id = ?")
      .bind(campaign.id, userId, orgId)
      .run();
  }
  return { ok: true };
}

export async function setLeaderboardEnabled(
  db: D1Database,
  a: Access,
  orgId: string,
  enabled: boolean,
) {
  await assertOrgAdmin(db, a, orgId);
  await db
    .prepare("UPDATE orgs SET leaderboard_enabled = ? WHERE id = ?")
    .bind(enabled ? 1 : 0, orgId)
    .run();
}

export async function setDisplayName(
  db: D1Database,
  a: Access,
  orgId: string,
  name: string | null,
) {
  await assertOrgMember(db, a, orgId);
  await db
    .prepare("UPDATE memberships SET display_name = ? WHERE user_id = ? AND org_id = ?")
    .bind(name, a.user.id, orgId)
    .run();
}

export async function leaderboard(db: D1Database, a: Access, orgId: string) {
  const { org, isAdmin } = await assertOrgMember(db, a, orgId);
  if (!org.leaderboard_enabled) return { enabled: false, isAdmin, rows: [] as LeaderRow[] };
  const { results: people } = await db
    .prepare(
      "SELECT user_id, display_name FROM memberships WHERE org_id = ? AND role = 'learner' ORDER BY created_at",
    )
    .bind(orgId)
    .all<{ user_id: string; display_name: string | null }>();
  const { results: events } = await db
    .prepare("SELECT user_id, run_id, kind, points, ts FROM events WHERE org_id = ?")
    .bind(orgId)
    .all<EventLite>();
  const best = scoreRuns(events);
  const rows: LeaderRow[] = people
    .map((p, i) => ({
      name: p.display_name?.trim() || `Teammate ${i + 1}`,
      score: best.get(p.user_id)?.score ?? 0,
      complete: best.get(p.user_id)?.status === "Complete",
      you: p.user_id === a.user.id,
    }))
    .filter((r) => r.score > 0 || r.you)
    .sort((x, y) => y.score - x.score)
    .map((r, i) => ({ ...r, rank: i + 1 }));
  return { enabled: true, isAdmin, rows };
}
export type LeaderRow = {
  rank?: number;
  name: string;
  score: number;
  complete: boolean;
  you: boolean;
};

export async function exportEvents(db: D1Database, a: Access, orgId: string) {
  await assertOrgAdmin(db, a, orgId);
  const { results } = await db
    .prepare(
      `SELECT e.ts, u.email, e.shift, e.kind, e.scenario_id, e.choice_id, e.good, e.points, e.controls, e.run_id,
              CASE WHEN e.kind = 'shift_complete' THEN e.xapi END AS xapi
         FROM events e JOIN users u ON u.id = e.user_id
        WHERE e.org_id = ? ORDER BY e.ts`,
    )
    .bind(orgId)
    .all<{
      ts: number;
      email: string;
      shift: string;
      kind: string;
      scenario_id: string | null;
      choice_id: string | null;
      good: number | null;
      points: number;
      controls: string | null;
      run_id: string;
      xapi: string | null;
    }>();
  return results;
}

/* ------------------------------------------------------------------ the decision log */

export type EventInput = {
  runId: string;
  choiceId?: string;
  complete?: boolean;
  shift?: string;
  timing?: unknown;
  /** Sunday's sort: the answers, scored on the server. */
  sort?: unknown;
  /** The org whose shift is being played. */
  orgId?: string | null;
};

/** Shifts this person has finished (passed), in either the game or the click-through. */
export async function finishedShifts(db: D1Database, userId: string): Promise<string[]> {
  const rows = await db
    .prepare("SELECT DISTINCT shift FROM events WHERE user_id = ? AND kind = 'shift_complete'")
    .bind(userId)
    .all<{ shift: string }>();
  return (rows.results ?? []).map((r) => r.shift);
}

/**
 * Admins of the org being played (directly, or as the MSP that owns it) and the owner see every shift, to set up and
 * demo; learners take them in order. Only roles over that same org count: an admin of some other workspace (say, a
 * partner workspace someone set up for themselves) doesn't skip the order in their employer's org.
 */
export async function skipsOrder(db: D1Database, a: Access, owner: boolean, orgId: string | null): Promise<boolean> {
  if (owner) return true;
  if (!orgId) return false;
  if (a.memberships.some((m) => m.role === "org_admin" && m.org_id === orgId)) return true;
  const org = await orgRow(db, orgId);
  return !!org?.partner_id && partnerIds(a).includes(org.partner_id);
}

/** Every decision a run must hold before its completion counts: one per beat of that shift. Null: not decision-based. */
export function requiredScenarios(shift: string): string[] | null {
  if (shift === "monday") return mondayScenarios.map((s) => s.id);
  // Monday Express (the Short Shift's cut of Monday): its five beats. The new-hire shift resolves through shiftById.
  if (shift === EXPRESS_ID) return [...EXPRESS_SCENARIOS];
  const def = shiftById(shift);
  return def ? def.beats.map((b) => b.scenario.id) : null;
}

/**
 * Is this run's completion backed by the decision log? Every required beat of the shift must have a decision under
 * the same run, person and org. Returns the number of decisions found (the evidence pack shows it).
 */
export async function completionProblem(
  db: D1Database,
  userId: string,
  orgId: string,
  runId: string,
  shift: string,
  sort?: unknown,
): Promise<{ problem: string | null; decisions: number }> {
  if (shift === "sunday") {
    const s = scoreSort(sort, SUNDAY_SORT);
    return { problem: s.passed ? null : "The sort's answers don't add up to a pass.", decisions: s.answered };
  }
  const required = requiredScenarios(shift);
  if (!required) return { problem: "Unknown shift", decisions: 0 };
  const { results } = await db
    .prepare(
      "SELECT DISTINCT scenario_id FROM events WHERE user_id = ? AND org_id = ? AND run_id = ? AND kind = 'decision' AND scenario_id IS NOT NULL",
    )
    .bind(userId, orgId, runId)
    .all<{ scenario_id: string }>();
  const missing = missingDecisions(required, results.map((r) => r.scenario_id));
  return {
    problem: missing.length ? `This run is missing ${missing.length} of ${required.length} decisions.` : null,
    decisions: required.length - missing.length,
  };
}

/** Client-reported time split for a finished shift. Clamped: it's informational, never scored. */
function cleanTiming(
  t: unknown,
): {
  onTask: number;
  exploring: number;
  finds: number;
  findsTotal: number;
  mode: "game" | "course";
} | null {
  if (!t || typeof t !== "object") return null;
  const o = t as Record<string, unknown>;
  const n = (v: unknown, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0;
  return {
    onTask: n(o.onTask, 4 * 3600),
    exploring: n(o.exploring, 4 * 3600),
    finds: n(o.finds, 50),
    findsTotal: n(o.findsTotal, 50),
    mode: o.mode === "course" ? "course" : "game",
  };
}

/** Scored on the server from the scenario content: the client only says which choice it made. */
/**
 * Which org an event is filed under: the one named by the client (the org whose shift is being played), which must be
 * one of the person's own active learner memberships. Without one, only an unambiguous single membership will do.
 */
export function eventOrg(a: Access, requested: string | null | undefined): string {
  const mine = a.memberships.filter((m) => m.role === "learner" && m.org_id).map((m) => m.org_id as string);
  if (requested) {
    if (!mine.includes(requested)) throw new Forbidden("Not a learner in that org");
    return requested;
  }
  if (mine.length === 1) return mine[0];
  if (!mine.length) throw new Forbidden("Not a learner in any org");
  throw new Forbidden("Say which org this is for (orgId)");
}

export async function recordEvent(db: D1Database, a: Access, input: EventInput, owner = false) {
  const orgId = eventOrg(a, input.orgId);
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(input.runId)) throw new Forbidden("Bad run id");
  const ts = now();
  const actor = {
    objectType: "Agent",
    account: { homePage: "https://dryruncyber.com", name: a.user.id },
  };

  if (input.complete) {
    const shift = input.shift ?? "monday";
    const timing = cleanTiming(input.timing);
    if (!(SHIFT_IDS as readonly string[]).includes(shift) || shift === "reminder")
      throw new Forbidden("Unknown shift");
    // A completion only counts when the same run holds a decision for every beat of the shift.
    const backed = await completionProblem(db, a.user.id, orgId, input.runId, shift, input.sort);
    if (backed.problem) throw new Forbidden(backed.problem);
    // Shifts unlock in order: a completion for one that isn't open yet doesn't count.
    if (!(await skipsOrder(db, a, owner, orgId))) {
      const lp = await learnerProgram(db, a.user.id, orgId);
      const lock = programLock(
        shift,
        await finishedShifts(db, a.user.id),
        lp ? { ...lp, now: ts } : null,
      );
      if (!lock.open)
        throw new Forbidden(
          "opensAt" in lock
            ? `${shiftName(shift)} isn't open yet`
            : `Finish ${shiftName(lock.needs)} first`,
        );
    }
    const statement = {
      actor,
      verb: { id: "http://adlnet.gov/expapi/verbs/completed", display: { "en-US": "completed" } },
      object: {
        id: `https://dryruncyber.com/xapi/shift/${shift}`,
        definition: { name: { "en-US": shift } },
      },
      result: {
        completion: true,
        score: { raw: POINTS.complete },
        extensions: { "https://dryruncyber.com/xapi/decisions": backed.decisions },
        ...(timing
          ? {
              duration: `PT${timing.onTask + timing.exploring}S`,
              extensions: {
                "https://dryruncyber.com/xapi/decisions": backed.decisions,
                "https://dryruncyber.com/xapi/on-task-seconds": timing.onTask,
                "https://dryruncyber.com/xapi/exploring-seconds": timing.exploring,
                "https://dryruncyber.com/xapi/finds": `${timing.finds}/${timing.findsTotal}`,
                // Taken as the 3D game or the click-through course: both complete the same training.
                "https://dryruncyber.com/xapi/mode": timing.mode,
              },
            }
          : {}),
      },
      timestamp: new Date(ts).toISOString(),
    };
    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO events (id, org_id, user_id, run_id, shift, kind, points, xapi, ts)
         VALUES (?, ?, ?, ?, ?, 'shift_complete', ?, ?, ?)`,
      )
      .bind(
        newId("e_"),
        orgId,
        a.user.id,
        input.runId,
        shift,
        POINTS.complete,
        JSON.stringify(statement),
        ts,
      )
      .run();
    return { orgId, points: POINTS.complete, recorded: !!res.meta?.changes };
  }

  const found = input.choiceId ? (choiceOf(input.choiceId) ?? weekChoiceOf(input.choiceId)) : null;
  if (!found) throw new Forbidden("Unknown choice");
  const { scenario, choice } = found;
  // A cut records under its own shift (Monday Express, the new-hire shift, a two-minute drill), but only for the
  // scenarios it really contains. Otherwise the scenario's own day.
  const shift =
    input.shift && scenarioInShift(input.shift, scenario.id) ? input.shift : String((scenario as { day?: string }).day ?? "monday");
  const good = !!choice.ok;
  const points = good ? POINTS.good : POINTS.missed;
  const controls = (scenario as unknown as { controls?: Record<string, string[]> }).controls ?? {};
  const statement = {
    actor,
    verb: { id: "http://adlnet.gov/expapi/verbs/answered", display: { "en-US": "answered" } },
    object: {
      id: `https://dryruncyber.com/xapi/scenario/${scenario.id}`,
      definition: { name: { "en-US": scenario.id } },
    },
    result: { success: good, response: choice.id, score: { raw: points } },
    context: { extensions: { "https://dryruncyber.com/xapi/controls": controls } },
    timestamp: new Date(ts).toISOString(),
  };
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO events (id, org_id, user_id, run_id, shift, kind, scenario_id, choice_id, good, points, controls, xapi, ts)
       VALUES (?, ?, ?, ?, ?, 'decision', ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      newId("e_"),
      orgId,
      a.user.id,
      input.runId,
      shift,
      scenario.id,
      choice.id,
      good ? 1 : 0,
      points,
      JSON.stringify(controls),
      JSON.stringify(statement),
      ts,
    )
    .run();
  return { orgId, points, recorded: !!res.meta?.changes };
}
