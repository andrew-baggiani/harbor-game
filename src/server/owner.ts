// The owner's console: every MSP and direct customer in one list, what each is worth, what needs a look,
// and a light CRM (stage, follow-up date, notes) on top. Stripe stays the record of money; revenue here is an
// estimate from list prices and current learner counts, labelled as such.
import type { D1Database } from "@/server/env";
import { newId } from "@/server/crypto";
import { PLAN } from "@/server/billing";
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

const price = (plan: string | null) =>
  plan === "msp"
    ? PLAN.partnerPerLearnerMonth
    : plan === "founders"
      ? PLAN.foundingPerLearnerMonth
      : plan === "teams"
        ? PLAN.businessPerLearnerMonth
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
            ? Math.round(seats * price(sub?.plan ?? null) * 100) / 100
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
