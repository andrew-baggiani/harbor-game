// Plans and seats. Stripe fills in paid plans later; until then trials and NFR seats live here.
import type { D1Database, Env } from "@/server/env";
import { newId } from "@/server/crypto";
import type { Access } from "@/server/db";

export const PLAN = {
  trialDays: 14,
  trialSeats: 10,
  nfrSeats: 25,
  /** Public list prices (USD), shown on the pricing page. */
  businessPerLearnerMonth: 1.99,
  foundingPerLearnerMonth: 1.49,
  partnerPerLearnerMonth: 1.25,
  minimumLearners: 5,
  /** Founding Partner Pilot: the first MSPs get free client pilots before they pay for anything. */
  foundingPartnerSpots: 25,
  pilotClients: 3,
  pilotSeats: 25,
  pilotDays: 30,
  /** Months the founding partner rate is locked for, from the partner's first paid month. */
  foundingLockMonths: 24,
  /** Above this, teams get a quote instead of a list price. */
  quoteFrom: 500,
} as const;

export { TEAM_TIERS, teamTier } from "@/content/pricing";

const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);

/** The owner's addresses, from the OWNER_EMAILS setting only. Unset means nobody is the owner. */
export function ownerEmails(env: Env): string[] {
  return (env.OWNER_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isOwner(env: Env, a: Access | null): boolean {
  return !!a && ownerEmails(env).includes(a.user.email.toLowerCase());
}

type Sub = {
  plan: string | null;
  seats: number | null;
  status: string;
  trial_ends_at: number | null;
};

async function latestSub(db: D1Database, orgId: string): Promise<Sub | null> {
  return db
    .prepare(
      "SELECT plan, seats, status, trial_ends_at FROM subscriptions WHERE org_id = ? ORDER BY created_at DESC LIMIT 1",
    )
    .bind(orgId)
    .first<Sub>();
}

/** Is this MSP on a paid partner plan? Then its client orgs are billed through it, with no pilot limits. */
export async function partnerPaid(db: D1Database, partnerId: string): Promise<boolean> {
  const row = await db
    .prepare(
      "SELECT 1 AS ok FROM subscriptions WHERE partner_id = ? AND plan = 'msp' AND status IN ('active', 'trialing', 'past_due') LIMIT 1",
    )
    .bind(partnerId)
    .first();
  return !!row;
}

/** What an org may do: null limit means no plan on file (pilot orgs made before billing): unlimited. */
export async function orgPlan(
  db: D1Database,
  orgId: string,
): Promise<{
  limit: number | null;
  active: boolean;
  plan: string | null;
  trialEndsAt: number | null;
}> {
  const sub = await latestSub(db, orgId);
  if (!sub) return { limit: null, active: true, plan: null, trialEndsAt: null };
  if (sub.plan === "pilot") {
    // A client pilot that converted: once the MSP pays, the client is billed through it, without limits.
    const org = await db
      .prepare("SELECT partner_id FROM orgs WHERE id = ?")
      .bind(orgId)
      .first<{ partner_id: string | null }>();
    if (org?.partner_id && (await partnerPaid(db, org.partner_id)))
      return { limit: null, active: true, plan: "msp", trialEndsAt: null };
  }
  const expired = sub.status === "trialing" && !!sub.trial_ends_at && sub.trial_ends_at < now();
  // past_due keeps access while Stripe retries the card.
  const active =
    !expired && (sub.status === "active" || sub.status === "trialing" || sub.status === "past_due");
  return {
    limit: active ? (sub.seats ?? null) : 0,
    active,
    plan: sub.plan,
    trialEndsAt: sub.trial_ends_at,
  };
}

export async function startTrial(db: D1Database, orgId: string) {
  await db
    .prepare(
      "INSERT INTO subscriptions (id, org_id, plan, seats, status, trial_ends_at, created_at) VALUES (?, ?, 'trial', ?, 'trialing', ?, ?)",
    )
    .bind(newId("s_"), orgId, PLAN.trialSeats, now() + PLAN.trialDays * DAY, now())
    .run();
}

/**
 * Before an MSP that isn't paying yet adds a client: is there a free pilot left? Null when the client can be added.
 * Paying MSPs (and the owner's own test partners on a paid plan) have no limit.
 */
export async function pilotProblem(db: D1Database, partnerId: string): Promise<string | null> {
  if (await partnerPaid(db, partnerId)) return null;
  const { pilotLock } = await import("@/server/pilot");
  const locked = await pilotLock(db, partnerId);
  if (locked) return locked;
  const row = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM subscriptions s JOIN orgs o ON o.id = s.org_id WHERE o.partner_id = ? AND s.plan = 'pilot'",
    )
    .bind(partnerId)
    .first<{ n: number }>();
  if ((row?.n ?? 0) >= PLAN.pilotClients)
    return `Your Founding Partner Pilot covers ${PLAN.pilotClients} free client pilots, and you've used them all. Start your partner plan from the portal to add more clients.`;
  return null;
}

/** A free client pilot: 25 learners for 30 days, then it pauses (records kept) until the MSP starts its plan. */
export async function startClientPilot(db: D1Database, orgId: string) {
  await db
    .prepare(
      "INSERT INTO subscriptions (id, org_id, plan, seats, status, trial_ends_at, created_at) VALUES (?, ?, 'pilot', ?, 'trialing', ?, ?)",
    )
    .bind(newId("s_"), orgId, PLAN.pilotSeats, now() + PLAN.pilotDays * DAY, now())
    .run();
}

export async function grantNfr(db: D1Database, orgId: string) {
  await db
    .prepare(
      "INSERT INTO subscriptions (id, org_id, plan, seats, status, created_at) VALUES (?, ?, 'nfr', ?, 'active', ?)",
    )
    .bind(newId("s_"), orgId, PLAN.nfrSeats, now())
    .run();
}

/** A readable message if adding `adding` learners would go past the org's plan, else null. */
export async function seatProblem(
  db: D1Database,
  orgId: string,
  adding: number,
): Promise<string | null> {
  const plan = await orgPlan(db, orgId);
  if (plan.limit === null || adding <= 0) return null;
  if (!plan.active)
    return plan.plan === "pilot"
      ? "This client's free pilot has ended. Its records are kept; start your partner plan to keep training."
      : "This workspace's trial has ended. Choose a plan to keep training.";
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM memberships WHERE org_id = ? AND role = 'learner'")
    .bind(orgId)
    .first<{ n: number }>();
  const used = row?.n ?? 0;
  if (used + adding > plan.limit) {
    const left = Math.max(0, plan.limit - used);
    return `Your ${plan.plan === "nfr" ? "NFR" : plan.plan === "trial" ? "trial" : plan.plan === "pilot" ? "pilot" : "plan"} covers ${plan.limit} learners and ${used} are already invited${left ? `, so ${left} more fit` : ""}.`;
  }
  return null;
}

/** May this person play the full game? Anyone with a workspace that's paid, trialing, NFR or a pre-billing pilot. */
export async function canPlay(db: D1Database, env: Env, a: Access | null): Promise<boolean> {
  if (!a) return false;
  if (isOwner(env, a)) return true;
  if (a.memberships.some((m) => m.role === "partner_admin")) return true;
  for (const m of a.memberships) {
    if (!m.org_id) continue;
    if ((await orgPlan(db, m.org_id)).active) return true;
  }
  return false;
}
