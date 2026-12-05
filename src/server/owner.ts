// The owner's console: every MSP and direct customer in one list, what each is worth, what needs a look,
// and a light CRM (stage, follow-up date, notes) on top. Stripe stays the record of money; revenue here is an
// estimate from list prices and current learner counts, labelled as such.
import { getEnv, type D1Database, type Env } from "@/server/env";
import { createMagicLink, findOrCreateUser, normEmail } from "@/server/db";
import { sendMagicLink } from "@/server/email";
import { newId } from "@/server/crypto";
import { grantNfr, PLAN, teamTier } from "@/server/billing";
import { ensureAudit } from "@/server/audit";

const DAY_MS = 86_400_000;

export const STAGES = ["lead", "pilot", "paying", "at_risk", "churned"] as const;
export type Stage = (typeof STAGES)[number];

let ready: Promise<void> | null = null;
async function ensureOwner(db: D1Database) {
  ready ??= (async () => {
    await db
      .prepare(
        "CREATE TABLE IF NOT EXISTS owner_crm (account TEXT PRIMARY KEY, stage TEXT, follow_up INTEGER, updated_at INTEGER NOT NULL)",
      )
      .run();
    await db
      .prepare(
        "CREATE TABLE IF NOT EXISTS owner_notes (id TEXT PRIMARY KEY, account TEXT NOT NULL, at INTEGER NOT NULL, text TEXT NOT NULL)",
      )
      .run();
    await db
      .prepare("CREATE INDEX IF NOT EXISTS owner_notes_account ON owner_notes (account, at)")
      .run();
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

type SubRow = {
  owner: string;
  plan: string | null;
  seats: number | null;
  status: string;
  trial_ends_at: number | null;
  stripe_subscription_id: string | null;
  created_at: number;
};

export type Account = {
  key: string; // "p:<partnerId>" or "o:<orgId>"
  kind: "msp" | "direct";
  id: string;
  name: string;
  createdAt: number; // ms
  admins: string[];
  clients: number | null; // MSPs only
  learners: number;
  plan: string | null; // msp, teams, founders, trial, pilot, nfr, or null
  status: string | null; // Stripe-style status, or null with no plan
  paid: boolean;
  endsAt: number | null; // trial or pilot end, ms
  mrr: number; // estimated monthly revenue, USD
  lastActive: number | null; // last training decision, ms
  founding: { approvedBy: string; vetted: boolean } | null;
  pilots: { active: number; ended: number } | null;
  stage: Stage;
  stageSet: boolean; // false: derived from the plan, not chosen by the owner
  followUp: number | null; // ms
  notes: number;
};

/** List rate for a plan; teams plans use the volume tier for their seat count. */
const price = (plan: string | null, seats: number = PLAN.minimumLearners) =>
  plan === "msp"
    ? PLAN.partnerPerLearnerMonth
    : plan === "founders"
      ? teamTier(seats).founding
      : plan === "teams"
        ? teamTier(seats).list
        : 0;

function derivedStage(a: Pick<Account, "paid" | "status" | "plan">): Stage {
  if (a.paid)
    return a.status === "past_due" || a.status === "unpaid"
      ? "at_risk"
      : a.status === "canceled"
        ? "churned"
        : "paying";
  if (a.plan === "trial" || a.plan === "pilot" || a.plan === "nfr") return "pilot";
  return "lead";
}

const toMs = (s: number | null) => (s == null ? null : s < 1e12 ? s * 1000 : s);

export async function ownerOverview(db: D1Database) {
  await ensureOwner(db);
  const [partners, orgs, subs, learnersByOrg, activityByOrg, admins, founding, crm, noteCounts] =
    await Promise.all([
      db
        .prepare("SELECT id, name, created_at FROM partners ORDER BY created_at")
        .all<{ id: string; name: string; created_at: number }>(),
      db
        .prepare("SELECT id, name, partner_id, created_at FROM orgs ORDER BY created_at")
        .all<{ id: string; name: string; partner_id: string | null; created_at: number }>(),
      db
        .prepare(
          "SELECT COALESCE(partner_id, org_id) AS owner, plan, seats, status, trial_ends_at, stripe_subscription_id, created_at FROM subscriptions ORDER BY created_at",
        )
        .all<SubRow>(),
      db
        .prepare(
          "SELECT org_id, COUNT(*) AS n FROM memberships WHERE role = 'learner' AND org_id IS NOT NULL GROUP BY org_id",
        )
        .all<{ org_id: string; n: number }>(),
      db
        .prepare("SELECT org_id, MAX(ts) AS at FROM events GROUP BY org_id")
        .all<{ org_id: string; at: number }>(),
      db
        .prepare(
          "SELECT COALESCE(m.partner_id, m.org_id) AS owner, u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.role IN ('partner_admin', 'org_admin')",
        )
        .all<{ owner: string; email: string }>(),
      db
        .prepare("SELECT partner_id, approved_by, vetted_at FROM founding_partners")
        .all<{ partner_id: string; approved_by: string; vetted_at: number | null }>()
        .catch(() => ({
          results: [] as { partner_id: string; approved_by: string; vetted_at: number | null }[],
        })),
      db
        .prepare("SELECT account, stage, follow_up FROM owner_crm")
        .all<{ account: string; stage: string | null; follow_up: number | null }>(),
      db
        .prepare("SELECT account, COUNT(*) AS n FROM owner_notes GROUP BY account")
        .all<{ account: string; n: number }>(),
    ]);

  const learners = new Map(learnersByOrg.results.map((r) => [r.org_id, r.n]));
  const activity = new Map(activityByOrg.results.map((r) => [r.org_id, r.at]));
  const latestSub = new Map<string, SubRow>();
  for (const s of subs.results) latestSub.set(s.owner, s); // ordered by created_at, so the last one wins
  const adminsOf = new Map<string, string[]>();
  for (const a of admins.results)
    adminsOf.set(a.owner, [...(adminsOf.get(a.owner) ?? []), a.email]);
  const foundingOf = new Map(founding.results.map((f) => [f.partner_id, f]));
  const crmOf = new Map(crm.results.map((c) => [c.account, c]));
  const notesOf = new Map(noteCounts.results.map((n) => [n.account, n.n]));
  const now = Date.now();

  const withCrm = (a: Omit<Account, "stage" | "stageSet" | "followUp" | "notes">): Account => {
    const c = crmOf.get(a.key);
    const chosen =
      c?.stage && (STAGES as readonly string[]).includes(c.stage) ? (c.stage as Stage) : null;
    return {
      ...a,
      stage: chosen ?? derivedStage(a),
      stageSet: !!chosen,
      followUp: c?.follow_up ?? null,
      notes: notesOf.get(a.key) ?? 0,
    };
  };

  const accounts: Account[] = [];
  for (const p of partners.results) {
    const clientOrgs = orgs.results.filter((o) => o.partner_id === p.id);
    const n = clientOrgs.reduce((sum, o) => sum + (learners.get(o.id) ?? 0), 0);
    const sub = latestSub.get(p.id);
    const pilotSubs = clientOrgs
      .map((o) => latestSub.get(o.id))
      .filter((s): s is SubRow => s?.plan === "pilot");
    const paid = !!sub?.stripe_subscription_id && sub.plan === "msp";
    const last = Math.max(0, ...clientOrgs.map((o) => activity.get(o.id) ?? 0));
    const f = foundingOf.get(p.id);
    accounts.push(
      withCrm({
        key: `p:${p.id}`,
        kind: "msp",
        id: p.id,
        name: p.name,
        createdAt: p.created_at,
        admins: adminsOf.get(p.id) ?? [],
        clients: clientOrgs.length,
        learners: n,
        plan: sub?.plan ?? (pilotSubs.length ? "pilot" : null),
        status: sub?.status ?? null,
        paid,
        endsAt: null,
        mrr: paid && sub?.status !== "canceled" ? Math.round(n * price("msp") * 100) / 100 : 0,
        lastActive: last || null,
        founding: f ? { approvedBy: f.approved_by, vetted: !!f.vetted_at } : null,
        pilots: {
          active: pilotSubs.filter((s) => (toMs(s.trial_ends_at) ?? 0) > now).length,
          ended: pilotSubs.filter((s) => (toMs(s.trial_ends_at) ?? 0) <= now).length,
        },
      }),
    );
  }
  for (const o of orgs.results.filter((o) => !o.partner_id)) {
    const sub = latestSub.get(o.id);
    const paid = !!sub?.stripe_subscription_id;
    const seats = sub?.seats ?? learners.get(o.id) ?? 0;
    accounts.push(
      withCrm({
        key: `o:${o.id}`,
        kind: "direct",
        id: o.id,
        name: o.name,
        createdAt: o.created_at,
        admins: adminsOf.get(o.id) ?? [],
        clients: null,
        learners: learners.get(o.id) ?? 0,
        plan: sub?.plan ?? null,
        status: sub?.status ?? null,
        paid,
        endsAt: sub?.status === "trialing" ? toMs(sub.trial_ends_at) : null,
        mrr:
          paid && sub?.status !== "canceled"
            ? Math.round(seats * price(sub?.plan ?? null, seats) * 100) / 100
            : 0,
        lastActive: activity.get(o.id) ?? null,
        founding: null,
        pilots: null,
      }),
    );
  }

  // Client pilots ending soon belong on the MSP's watch list, named by client.
  const pilotEnds = orgs.results
    .filter((o) => o.partner_id)
    .map((o) => ({ org: o, sub: latestSub.get(o.id) }))
    .filter((x) => x.sub?.plan === "pilot" && x.sub.status === "trialing")
    .map((x) => ({
      partner: x.org.partner_id as string,
      client: x.org.name,
      endsAt: toMs(x.sub!.trial_ends_at),
    }));

  const watch: { key: string; name: string; reason: string; tone: "alarm" | "amber" | "violet" }[] =
    [];
  for (const a of accounts) {
    if (a.status === "past_due" || a.status === "unpaid")
      watch.push({ key: a.key, name: a.name, reason: "Payment failing", tone: "alarm" });
    if (a.endsAt && a.endsAt > now && a.endsAt - now < 7 * DAY_MS)
      watch.push({
        key: a.key,
        name: a.name,
        reason: `${a.plan === "trial" ? "Trial" : "Plan"} ends in ${Math.ceil((a.endsAt - now) / DAY_MS)} days`,
        tone: "amber",
      });
    if (a.endsAt && a.endsAt <= now && !a.paid)
      watch.push({ key: a.key, name: a.name, reason: "Trial ended, not paying", tone: "amber" });
    if (a.followUp && a.followUp <= now + DAY_MS)
      watch.push({
        key: a.key,
        name: a.name,
        reason: a.followUp < now ? "Follow-up overdue" : "Follow up today",
        tone: "violet",
      });
    if (a.paid && a.learners > 0 && (!a.lastActive || now - a.lastActive > 30 * DAY_MS))
      watch.push({
        key: a.key,
        name: a.name,
        reason: "Paying, no training in 30 days",
        tone: "amber",
      });
    if (a.founding && !a.founding.vetted)
      watch.push({
        key: a.key,
        name: a.name,
        reason: "Founding partner waiting for your confirmation",
        tone: "violet",
      });
  }
  for (const p of pilotEnds) {
    if (!p.endsAt || p.endsAt - now > 7 * DAY_MS) continue;
    const a = accounts.find((x) => x.key === `p:${p.partner}`);
    if (a && !a.paid)
      watch.push({
        key: a.key,
        name: a.name,
        reason:
          p.endsAt > now
            ? `${p.client} pilot ends in ${Math.ceil((p.endsAt - now) / DAY_MS)} days`
            : `${p.client} pilot ended`,
        tone: "amber",
      });
  }

  const totals = {
    mrr: Math.round(accounts.reduce((s, a) => s + a.mrr, 0) * 100) / 100,
    payingMsps: accounts.filter((a) => a.kind === "msp" && a.paid && a.status !== "canceled")
      .length,
    msps: accounts.filter((a) => a.kind === "msp").length,
    payingDirect: accounts.filter((a) => a.kind === "direct" && a.paid && a.status !== "canceled")
      .length,
    direct: accounts.filter((a) => a.kind === "direct").length,
    learners: accounts.reduce((s, a) => s + a.learners, 0),
    pilots:
      accounts.reduce((s, a) => s + (a.pilots?.active ?? 0), 0) +
      accounts.filter(
        (a) =>
          a.kind === "direct" &&
          (a.plan === "trial" || a.plan === "pilot") &&
          a.status === "trialing",
      ).length,
    activeThisWeek: accounts.filter((a) => a.lastActive && now - a.lastActive < 7 * DAY_MS).length,
  };
  const newLeads = await db
    .prepare("SELECT COUNT(*) AS n FROM leads WHERE status = 'new'")
    .first<{ n: number }>()
    .catch(() => null);

  return {
    totals,
    accounts,
    watch,
    newLeads: newLeads?.n ?? 0,
    priced: { msp: price("msp"), teams: price("teams"), founders: price("founders") },
  };
}

function parseKey(key: string): { kind: "p" | "o"; id: string } | null {
  const m = /^([po]):([a-z0-9_]+)$/i.exec(key);
  return m ? { kind: m[1] as "p" | "o", id: m[2] } : null;
}

/** One account's history: notes, plus every audited action that touched it or its clients. */
export async function ownerTimeline(db: D1Database, key: string) {
  await ensureOwner(db);
  await ensureAudit(db);
  const k = parseKey(key);
  if (!k) return { notes: [], events: [] };
  const ids = [k.id];
  if (k.kind === "p") {
    const { results } = await db
      .prepare("SELECT id FROM orgs WHERE partner_id = ?")
      .bind(k.id)
      .all<{ id: string }>();
    ids.push(...results.map((r) => r.id));
  }
  const notes = await db
    .prepare("SELECT id, at, text FROM owner_notes WHERE account = ? ORDER BY at DESC LIMIT 200")
    .bind(key)
    .all<{ id: string; at: number; text: string }>();
  const like = ids.map(() => "target LIKE ?").join(" OR ");
  const events = await db
    .prepare(
      `SELECT at, email, area, action, target, status FROM audit_log WHERE ${like} ORDER BY at DESC LIMIT 200`,
    )
    .bind(...ids.map((id) => `%${id}%`))
    .all<{
      at: number;
      email: string | null;
      area: string;
      action: string;
      target: string | null;
      status: number | null;
    }>();
  return { notes: notes.results, events: events.results };
}

export async function recentAudit(db: D1Database, limit = 100) {
  await ensureAudit(db);
  const { results } = await db
    .prepare(
      "SELECT at, email, area, action, target, status FROM audit_log ORDER BY at DESC LIMIT ?",
    )
    .bind(Math.min(500, Math.max(1, limit)))
    .all<{
      at: number;
      email: string | null;
      area: string;
      action: string;
      target: string | null;
      status: number | null;
    }>();
  return results;
}

export async function setCrm(
  db: D1Database,
  key: string,
  input: { stage?: string | null; followUp?: number | null },
) {
  await ensureOwner(db);
  if (!parseKey(key)) throw new Error("Unknown account.");
  const stage =
    input.stage === null
      ? null
      : input.stage && (STAGES as readonly string[]).includes(input.stage)
        ? input.stage
        : undefined;
  const followUp =
    input.followUp === null
      ? null
      : typeof input.followUp === "number" && Number.isFinite(input.followUp)
        ? input.followUp
        : undefined;
  const row = await db
    .prepare("SELECT stage, follow_up FROM owner_crm WHERE account = ?")
    .bind(key)
    .first<{ stage: string | null; follow_up: number | null }>();
  await db
    .prepare(
      "INSERT INTO owner_crm (account, stage, follow_up, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(account) DO UPDATE SET stage = excluded.stage, follow_up = excluded.follow_up, updated_at = excluded.updated_at",
    )
    .bind(
      key,
      stage === undefined ? (row?.stage ?? null) : stage,
      followUp === undefined ? (row?.follow_up ?? null) : followUp,
      Date.now(),
    )
    .run();
}

export async function addNote(db: D1Database, key: string, text: string) {
  await ensureOwner(db);
  if (!parseKey(key)) throw new Error("Unknown account.");
  const t = text.trim().slice(0, 4000);
  if (!t) throw new Error("Write a note first.");
  await db
    .prepare("INSERT INTO owner_notes (id, account, at, text) VALUES (?, ?, ?, ?)")
    .bind(newId("n_"), key, Date.now(), t)
    .run();
}

export async function deleteNote(db: D1Database, key: string, id: string) {
  await ensureOwner(db);
  await db.prepare("DELETE FROM owner_notes WHERE account = ? AND id = ?").bind(key, id).run();
}

/* ------------------------------------------------------------------ management */

const nowS = () => Math.floor(Date.now() / 1000);
const DAY_S = 86_400;

function need(key: string) {
  const k = parseKey(key);
  if (!k) throw new Error("Unknown account.");
  return k;
}

async function orgIdsOf(
  db: D1Database,
  key: string,
): Promise<{ kind: "p" | "o"; id: string; orgIds: string[] }> {
  const k = need(key);
  if (k.kind === "o") return { ...k, orgIds: [k.id] };
  const { results } = await db
    .prepare("SELECT id FROM orgs WHERE partner_id = ?")
    .bind(k.id)
    .all<{ id: string }>();
  return { ...k, orgIds: results.map((r) => r.id) };
}

/** Everything the owner can act on for one account: clients (MSPs), learners (customers), admins and plan rows. */
export async function accountDetail(db: D1Database, key: string) {
  const k = await orgIdsOf(db, key);
  const name =
    k.kind === "p"
      ? (
          await db
            .prepare("SELECT name FROM partners WHERE id = ?")
            .bind(k.id)
            .first<{ name: string }>()
        )?.name
      : (
          await db
            .prepare("SELECT name FROM orgs WHERE id = ?")
            .bind(k.id)
            .first<{ name: string }>()
        )?.name;
  if (!name) throw new Error("That account no longer exists.");
  const admins = await db
    .prepare(
      `SELECT m.id AS membershipId, u.id AS userId, u.email, m.role FROM memberships m JOIN users u ON u.id = m.user_id
        WHERE ${k.kind === "p" ? "m.partner_id = ? AND m.role = 'partner_admin'" : "m.org_id = ? AND m.role = 'org_admin'"} ORDER BY m.created_at`,
    )
    .bind(k.id)
    .all<{ membershipId: string; userId: string; email: string; role: string }>();
  const subs = await db
    .prepare(
      `SELECT id, org_id AS orgId, plan, seats, status, trial_ends_at AS endsAt, stripe_customer_id AS customer, stripe_subscription_id AS subscription, created_at AS createdAt
         FROM subscriptions WHERE ${k.kind === "p" ? "partner_id = ? OR org_id IN (SELECT id FROM orgs WHERE partner_id = ?)" : "org_id = ?"} ORDER BY created_at DESC`,
    )
    .bind(...(k.kind === "p" ? [k.id, k.id] : [k.id]))
    .all<{
      id: string;
      orgId: string | null;
      plan: string | null;
      seats: number | null;
      status: string;
      endsAt: number | null;
      customer: string | null;
      subscription: string | null;
      createdAt: number;
    }>();
  const clients =
    k.kind === "p"
      ? (
          await db
            .prepare(
              `SELECT o.id, o.name, o.domain, o.created_at AS createdAt,
                      (SELECT COUNT(*) FROM memberships m WHERE m.org_id = o.id AND m.role = 'learner') AS learners,
                      (SELECT MAX(ts) FROM events e WHERE e.org_id = o.id) AS lastActive
                 FROM orgs o WHERE o.partner_id = ? ORDER BY o.created_at`,
            )
            .bind(k.id)
            .all<{
              id: string;
              name: string;
              domain: string | null;
              createdAt: number;
              learners: number;
              lastActive: number | null;
            }>()
        ).results
      : [];
  const learners =
    k.kind === "o"
      ? (
          await db
            .prepare(
              `SELECT m.id AS membershipId, u.id AS userId, u.email, m.display_name AS displayName, m.created_at AS addedAt,
                      (SELECT MAX(ts) FROM events e WHERE e.user_id = u.id AND e.org_id = m.org_id) AS lastActive,
                      (SELECT COUNT(*) FROM events e WHERE e.user_id = u.id AND e.org_id = m.org_id AND e.kind = 'shift_complete') AS shiftsDone
                 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? AND m.role = 'learner' ORDER BY u.email`,
            )
            .bind(k.id)
            .all<{
              membershipId: string;
              userId: string;
              email: string;
              displayName: string | null;
              addedAt: number;
              lastActive: number | null;
              shiftsDone: number;
            }>()
        ).results
      : [];
  const org =
    k.kind === "o"
      ? await db
          .prepare("SELECT domain, partner_id AS partnerId FROM orgs WHERE id = ?")
          .bind(k.id)
          .first<{ domain: string | null; partnerId: string | null }>()
      : null;
  return {
    key,
    kind: k.kind === "p" ? "msp" : "direct",
    name,
    domain: org?.domain ?? null,
    admins: admins.results,
    subscriptions: subs.results.map((s) => ({
      ...s,
      endsAt: toMs(s.endsAt),
      createdAt: toMs(s.createdAt),
    })),
    clients,
    learners,
  };
}

export async function renameAccount(db: D1Database, key: string, name: string) {
  const k = need(key);
  const n = name.trim().slice(0, 120);
  if (!n) throw new Error("Enter a name.");
  await db
    .prepare(`UPDATE ${k.kind === "p" ? "partners" : "orgs"} SET name = ? WHERE id = ?`)
    .bind(n, k.id)
    .run();
}

export async function setDomain(db: D1Database, orgId: string, domain: string | null) {
  const d = domain?.trim().toLowerCase().replace(/^@/, "") || null;
  if (d && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) throw new Error("That doesn't look like a domain.");
  await db.prepare("UPDATE orgs SET domain = ? WHERE id = ?").bind(d, orgId).run();
}

async function signInLink(
  db: D1Database,
  env: Env,
  origin: string,
  email: string,
  next: string,
  purpose: "signin" | "invite",
) {
  const user = await findOrCreateUser(db, email);
  const token = await createMagicLink(db, user.id, next);
  const link = `${origin}/api/auth/verify?token=${encodeURIComponent(token)}`;
  const sent = await sendMagicLink(env, email, link, purpose);
  return { user, emailed: sent.provider !== "log" };
}

/** Make someone an admin of an MSP or a customer, and email them a sign-in link. */
export async function addAdmin(
  db: D1Database,
  env: Env,
  origin: string,
  key: string,
  rawEmail: string,
) {
  const k = need(key);
  const email = normEmail(rawEmail);
  if (!email) throw new Error("Enter a valid email.");
  const user = await findOrCreateUser(db, email);
  const role = k.kind === "p" ? "partner_admin" : "org_admin";
  await db
    .prepare(
      `INSERT INTO memberships (id, user_id, partner_id, org_id, role, created_at) SELECT ?, ?, ?, ?, ?, ?
        WHERE NOT EXISTS (SELECT 1 FROM memberships WHERE user_id = ? AND role = ? AND ${k.kind === "p" ? "partner_id" : "org_id"} = ?)`,
    )
    .bind(
      newId("m_"),
      user.id,
      k.kind === "p" ? k.id : null,
      k.kind === "o" ? k.id : null,
      role,
      Date.now(),
      user.id,
      role,
      k.id,
    )
    .run();
  const { emailed } = await signInLink(db, env, origin, email, "/portal", "signin");
  return { emailed };
}

/** Remove an admin or a learner from this account (their user and training history elsewhere stay). */
export async function removeMember(db: D1Database, key: string, membershipId: string) {
  const k = await orgIdsOf(db, key);
  const m = await db
    .prepare("SELECT id, user_id, org_id, partner_id, role FROM memberships WHERE id = ?")
    .bind(membershipId)
    .first<{
      id: string;
      user_id: string;
      org_id: string | null;
      partner_id: string | null;
      role: string;
    }>();
  const belongs = m && (m.partner_id === k.id || (m.org_id && k.orgIds.includes(m.org_id)));
  if (!m || !belongs) throw new Error("That person isn't on this account.");
  const stmts = [db.prepare("DELETE FROM memberships WHERE id = ?").bind(m.id)];
  if (m.role === "learner" && m.org_id)
    stmts.push(
      db
        .prepare("DELETE FROM assignments WHERE org_id = ? AND user_id = ?")
        .bind(m.org_id, m.user_id),
    );
  await db.batch(stmts);
  // Webhooks (learner.removed, feeds PSA billing counts). Loaded lazily, like in addLearners.
  if (m.role === "learner" && m.org_id) {
    const who = await db.prepare("SELECT email FROM users WHERE id = ?").bind(m.user_id).first<{ email: string }>();
    const { learnerRemoved } = await import("@/server/api/events");
    await learnerRemoved(db, await getEnv(), m.org_id, { id: m.user_id, email: who?.email ?? null });
  }
}

export async function sendSignIn(db: D1Database, env: Env, origin: string, rawEmail: string) {
  const email = normEmail(rawEmail);
  if (!email) throw new Error("Enter a valid email.");
  return signInLink(db, env, origin, email, "/portal", "signin");
}

async function latestOrgSub(db: D1Database, orgId: string) {
  return db
    .prepare(
      "SELECT id, plan, status, trial_ends_at, stripe_subscription_id FROM subscriptions WHERE org_id = ? ORDER BY created_at DESC LIMIT 1",
    )
    .bind(orgId)
    .first<{
      id: string;
      plan: string | null;
      status: string;
      trial_ends_at: number | null;
      stripe_subscription_id: string | null;
    }>();
}

/** Give a trial or pilot more days (from today if it already ended). */
export async function extendPlan(db: D1Database, orgId: string, days: number) {
  const d = Math.max(1, Math.min(365, Math.floor(days)));
  const sub = await latestOrgSub(db, orgId);
  if (!sub || sub.stripe_subscription_id)
    throw new Error(
      "Only trials and pilots can be extended here. Paid plans are managed in Stripe.",
    );
  if (sub.plan !== "trial" && sub.plan !== "pilot")
    throw new Error("This workspace isn't on a trial or pilot.");
  const from = Math.max(nowS(), sub.trial_ends_at ?? nowS());
  await db
    .prepare("UPDATE subscriptions SET trial_ends_at = ?, status = 'trialing' WHERE id = ?")
    .bind(from + d * DAY_S, sub.id)
    .run();
}

export async function endTrialNow(db: D1Database, orgId: string) {
  const sub = await latestOrgSub(db, orgId);
  if (!sub || sub.stripe_subscription_id || (sub.plan !== "trial" && sub.plan !== "pilot"))
    throw new Error("No trial or pilot to end.");
  await db
    .prepare("UPDATE subscriptions SET trial_ends_at = ? WHERE id = ?")
    .bind(nowS() - 1, sub.id)
    .run();
}

export async function startTrialFor(db: D1Database, orgId: string, days: number, seats: number) {
  const sub = await latestOrgSub(db, orgId);
  if (sub?.stripe_subscription_id && sub.status !== "canceled")
    throw new Error("This workspace has a paid plan in Stripe.");
  await db
    .prepare(
      "INSERT INTO subscriptions (id, org_id, plan, seats, status, trial_ends_at, created_at) VALUES (?, ?, 'trial', ?, 'trialing', ?, ?)",
    )
    .bind(
      newId("s_"),
      orgId,
      Math.max(1, Math.min(10000, Math.floor(seats))),
      nowS() + Math.max(1, Math.min(365, Math.floor(days))) * DAY_S,
      nowS(),
    )
    .run();
}

export async function giveNfr(db: D1Database, orgId: string) {
  const sub = await latestOrgSub(db, orgId);
  if (sub?.stripe_subscription_id && sub.status !== "canceled")
    throw new Error("This workspace has a paid plan in Stripe.");
  await grantNfr(db, orgId);
}

export async function setSeats(db: D1Database, orgId: string, seats: number) {
  const sub = await latestOrgSub(db, orgId);
  if (!sub) throw new Error("No plan on file.");
  if (sub.stripe_subscription_id) throw new Error("Seats on a paid plan are changed in Stripe.");
  await db
    .prepare("UPDATE subscriptions SET seats = ? WHERE id = ?")
    .bind(Math.max(1, Math.min(10000, Math.floor(seats))), sub.id)
    .run();
}

export async function confirmFounding(db: D1Database, partnerId: string) {
  await db
    .prepare(
      "UPDATE founding_partners SET vetted_at = ? WHERE partner_id = ? AND vetted_at IS NULL",
    )
    .bind(nowS(), partnerId)
    .run();
}

/**
 * Delete an MSP (with all its clients) or a direct customer, and all their training records. Refused while a
 * Stripe subscription is live, so nobody keeps being billed for an account that's gone. The name must be typed.
 */
export async function deleteAccount(db: D1Database, key: string, confirmName: string) {
  const k = await orgIdsOf(db, key);
  const row =
    k.kind === "p"
      ? await db
          .prepare("SELECT name FROM partners WHERE id = ?")
          .bind(k.id)
          .first<{ name: string }>()
      : await db.prepare("SELECT name FROM orgs WHERE id = ?").bind(k.id).first<{ name: string }>();
  if (!row) throw new Error("That account no longer exists.");
  if (confirmName.trim() !== row.name.trim())
    throw new Error("Type the account name exactly to delete it.");
  const placeholders = k.orgIds.map(() => "?").join(", ") || "NULL";
  const live = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM subscriptions WHERE stripe_subscription_id IS NOT NULL AND status NOT IN ('canceled', 'incomplete_expired')
        AND (${k.kind === "p" ? "partner_id = ? OR " : ""}org_id IN (${placeholders}))`,
    )
    .bind(...(k.kind === "p" ? [k.id] : []), ...k.orgIds)
    .first<{ n: number }>();
  if ((live?.n ?? 0) > 0)
    throw new Error(
      "This account still has a live Stripe subscription. Cancel it in Stripe first, then delete.",
    );
  // Some tables are made on first use and may not exist yet; only touch the ones that do, all in one batch.
  const { results: present } = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all<{ name: string }>();
  const has = new Set(present.map((t) => t.name));
  const stmts = [];
  for (const table of [
    "events",
    "assignments",
    "campaigns",
    "directory_imports",
    "memberships",
    "subscriptions",
  ]) {
    if (k.orgIds.length && has.has(table))
      stmts.push(
        db.prepare(`DELETE FROM ${table} WHERE org_id IN (${placeholders})`).bind(...k.orgIds),
      );
  }
  if (k.kind === "p") {
    for (const table of [
      "memberships",
      "subscriptions",
      "partner_brand",
      "partner_programs",
      "founding_partners",
      "pilot_emails",
    ])
      if (has.has(table))
        stmts.push(db.prepare(`DELETE FROM ${table} WHERE partner_id = ?`).bind(k.id));
    stmts.push(db.prepare("DELETE FROM orgs WHERE partner_id = ?").bind(k.id));
    stmts.push(db.prepare("DELETE FROM partners WHERE id = ?").bind(k.id));
  } else {
    stmts.push(db.prepare("DELETE FROM orgs WHERE id = ?").bind(k.id));
  }
  for (const kk of [key, ...k.orgIds.map((id) => `o:${id}`)]) {
    stmts.push(db.prepare("DELETE FROM owner_crm WHERE account = ?").bind(kk));
    stmts.push(db.prepare("DELETE FROM owner_notes WHERE account = ?").bind(kk));
  }
  await ensureOwner(db);
  await db.batch(stmts);
  return { deleted: row.name, clients: k.kind === "p" ? k.orgIds.length : 0 };
}

/** Owner creates an MSP or a direct customer by hand, with its first admin (who gets a sign-in link). */
export async function createAccount(
  db: D1Database,
  env: Env,
  origin: string,
  input: {
    kind: "msp" | "direct";
    name: string;
    adminEmail?: string;
    domain?: string;
    trialDays?: number;
  },
) {
  const name = input.name.trim().slice(0, 120);
  if (!name) throw new Error("Enter a name.");
  const email = input.adminEmail ? normEmail(input.adminEmail) : null;
  if (input.adminEmail && !email) throw new Error("Enter a valid admin email.");
  let key: string;
  if (input.kind === "msp") {
    const id = newId("p_");
    await db
      .prepare("INSERT INTO partners (id, name, created_at) VALUES (?, ?, ?)")
      .bind(id, name, Date.now())
      .run();
    key = `p:${id}`;
  } else {
    const domain = input.domain?.trim().toLowerCase().replace(/^@/, "") || null;
    if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain))
      throw new Error("That doesn't look like a domain.");
    const id = newId("o_");
    await db
      .prepare(
        "INSERT INTO orgs (id, partner_id, name, domain, created_at) VALUES (?, NULL, ?, ?, ?)",
      )
      .bind(id, name, domain, Date.now())
      .run();
    if (input.trialDays) await startTrialFor(db, id, input.trialDays, PLAN.trialSeats);
    key = `o:${id}`;
  }
  const out = email ? await addAdmin(db, env, origin, key, email) : { emailed: false };
  return { key, emailed: out.emailed };
}
