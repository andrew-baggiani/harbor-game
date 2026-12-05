// The Founding Partner Pilot: the first 25 MSPs get their partner portal at once (when they apply from a business
// email), 25 free seats for their own team, and up to 3 free 30-day client pilots of 25 learners each. A daily job
// sends each founding partner a few short nudges and sends the owner one digest.
import type { D1Database, Env } from "@/server/env";
import { PLAN, ownerEmails, partnerPaid } from "@/server/billing";
import { sendMail } from "@/server/email";

const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);

/** Personal and free mailboxes: applications from these wait for a person to review them. */
const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "ymail.com",
  "rocketmail.com", "aol.com", "icloud.com", "me.com", "mac.com", "proton.me", "protonmail.com", "pm.me", "gmx.com",
  "gmx.net", "mail.com", "zoho.com", "zohomail.com", "yandex.com", "hey.com", "fastmail.com", "tutanota.com",
  "comcast.net", "att.net", "verizon.net", "sbcglobal.net", "cox.net", "charter.net", "bellsouth.net", "earthlink.net",
  "mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com", "yopmail.com",
]);

export function isBusinessEmail(email: string): boolean {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  return !!domain && domain.includes(".") && !FREE_MAIL.has(domain);
}

let ready = false;
/** Created on first use, like the leads table (same DDL in migrations-d1/0004_pilot.sql). */
export async function ensurePilot(db: D1Database) {
  if (ready) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS founding_partners (
        partner_id TEXT PRIMARY KEY, email TEXT NOT NULL, nfr_org_id TEXT, approved_by TEXT NOT NULL, started_at INTEGER NOT NULL,
        vetted_at INTEGER)`,
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS pilot_emails (
        partner_id TEXT NOT NULL, step TEXT NOT NULL, sent_at INTEGER NOT NULL, PRIMARY KEY (partner_id, step))`,
    )
    .run();
  // Tables made before vetting existed lack the column. Adding it twice throws, which is fine.
  await db.prepare("ALTER TABLE founding_partners ADD COLUMN vetted_at INTEGER").run().catch(() => {});
  ready = true;
}

/** Unconfirmed instant approvals allowed at once. Past this, applications wait for the owner like personal emails. */
const MAX_UNCONFIRMED = 5;
/** Instant approvals allowed across everyone in one hour. Past this, applications wait for the owner. */
export const AUTO_APPROVALS_PER_HOUR = 3;

/** Founding spots go to MSPs the owner has confirmed; an instant approval holds a place until then. */
export async function foundingSpotsLeft(db: D1Database): Promise<number> {
  await ensurePilot(db);
  const row = await db.prepare("SELECT COUNT(*) AS n FROM founding_partners").first<{ n: number }>();
  return Math.max(0, PLAN.foundingPartnerSpots - (row?.n ?? 0));
}

/**
 * The public counter on the partners page: only places the owner has confirmed (or approved by hand) are taken.
 * Instant approvals the owner hasn't vetted yet don't move it, so nobody can run it down with made-up applications.
 */
export async function publicSpotsLeft(db: D1Database): Promise<number> {
  await ensurePilot(db);
  const row = await db.prepare("SELECT COUNT(*) AS n FROM founding_partners WHERE vetted_at IS NOT NULL").first<{ n: number }>();
  return Math.max(0, PLAN.foundingPartnerSpots - (row?.n ?? 0));
}

async function unconfirmedCount(db: D1Database): Promise<number> {
  await ensurePilot(db);
  const row = await db.prepare("SELECT COUNT(*) AS n FROM founding_partners WHERE vetted_at IS NULL").first<{ n: number }>();
  return row?.n ?? 0;
}

/** May this application skip the hand review? Business email, an MSP name, a founding spot left, switch not off. */
export async function canAutoApprove(db: D1Database, env: Env, email: string, company: string | null): Promise<boolean> {
  if ((env.PILOT_AUTO_APPROVE ?? "on").toLowerCase() === "off") return false;
  if (!company || !isBusinessEmail(email)) return false;
  if ((await unconfirmedCount(db)) >= MAX_UNCONFIRMED) return false;
  return (await foundingSpotsLeft(db)) > 0;
}

/**
 * Marks a newly approved MSP as a founding partner, if a spot is left. Owner approvals are confirmed at once;
 * instant approvals get their portal and own seats now, and client pilots once the owner confirms them.
 */
export async function addFoundingPartner(db: D1Database, partnerId: string, email: string, nfrOrgId: string, approvedBy: "auto" | "owner") {
  if ((await foundingSpotsLeft(db)) <= 0) return false;
  await db
    .prepare("INSERT OR IGNORE INTO founding_partners (partner_id, email, nfr_org_id, approved_by, started_at, vetted_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(partnerId, email, nfrOrgId, approvedBy, now(), approvedBy === "owner" ? now() : null)
    .run();
  return true;
}

/** Owner confirms an instantly approved MSP is real: its client pilots unlock. */
export async function confirmFoundingPartner(db: D1Database, email: string): Promise<boolean> {
  await ensurePilot(db);
  const out = await db.prepare("UPDATE founding_partners SET vetted_at = ? WHERE email = ? AND vetted_at IS NULL").bind(now(), email).run();
  return (out.meta?.changes ?? 0) > 0;
}

/** Owner says an instant approval isn't an MSP: its founding place frees up and client pilots stay locked. */
export async function declineFoundingPartner(db: D1Database, email: string): Promise<boolean> {
  await ensurePilot(db);
  const out = await db.prepare("DELETE FROM founding_partners WHERE email = ? AND vetted_at IS NULL").bind(email).run();
  return (out.meta?.changes ?? 0) > 0;
}

/** Can this unpaid MSP start client pilots? Only a confirmed founding partner can. Null when it can. */
export async function pilotLock(db: D1Database, partnerId: string): Promise<string | null> {
  await ensurePilot(db);
  const row = await db.prepare("SELECT vetted_at FROM founding_partners WHERE partner_id = ?").bind(partnerId).first<{ vetted_at: number | null }>();
  if (!row) return "Free client pilots are part of the Founding Partner Pilot. Start your partner plan from the portal to add clients.";
  if (!row.vetted_at) return "Your free client pilots unlock once we've confirmed your MSP, usually the same business day. Your own team's 25 seats work now.";
  return null;
}

/** The words of the partner welcome (the sign-in link goes under them). */
export function partnerWelcome(founding: boolean, confirmed = true): { subject: string; lead: string; after: string } {
  if (!founding)
    return {
      subject: "Your Dry Run Cyber partner portal is ready",
      lead: "You're in. Your partner portal is ready, with 25 free seats for your own team.\n\nTonight: play Monday's shift yourself. It takes about twenty minutes.",
      after: "Reply to this email with anything, and it comes straight to me.\n\nAndrew, Dry Run Cyber",
    };
  return {
    subject: "Your Founding Partner Pilot is live",
    lead: [
      "You're in. Your partner portal is ready, with 25 free seats for your own team.",
      `You can also run free pilots for up to ${PLAN.pilotClients} clients: ${PLAN.pilotSeats} learners each, free for ${PLAN.pilotDays} days, no card. When a pilot converts, you pay $${PLAN.partnerPerLearnerMonth.toFixed(2)} per active learner per month, locked for two years, and you set your client's price.`,
      ...(confirmed ? [] : ["Client pilots unlock once I've confirmed your MSP, usually the same business day. I'll email you when they're on."]),
      "Tonight: play Monday's shift yourself. It takes about twenty minutes.",
    ].join("\n\n"),
    after: [
      "This week: pick one client with a compliance reason, like an insurance renewal or HIPAA, and add them in your portal. Their team gets an invite with their own company name in it.",
      "Reply to this email with anything, and it comes straight to me.",
      "Andrew, Dry Run Cyber",
    ].join("\n\n"),
  };
}

/* ----------------------------------------------------------------- daily job */

type Founding = { partner_id: string; email: string; nfr_org_id: string | null; started_at: number; vetted_at: number | null; name: string };
type ClientPilot = { org_id: string; name: string; trial_ends_at: number; created_at: number; learners: number; events: number; last_ts: number | null };

async function clientPilots(db: D1Database, partnerId: string): Promise<ClientPilot[]> {
  const { results } = await db
    .prepare(
      `SELECT o.id AS org_id, o.name, s.trial_ends_at, s.created_at,
         (SELECT COUNT(*) FROM memberships m WHERE m.org_id = o.id AND m.role = 'learner') AS learners,
         (SELECT COUNT(*) FROM events e WHERE e.org_id = o.id) AS events,
         (SELECT MAX(ts) FROM events e WHERE e.org_id = o.id) AS last_ts
       FROM orgs o JOIN subscriptions s ON s.org_id = o.id
       WHERE o.partner_id = ? AND s.plan = 'pilot'
       ORDER BY s.created_at`,
    )
    .bind(partnerId)
    .all<ClientPilot>();
  return results ?? [];
}

async function orgEvents(db: D1Database, orgId: string | null): Promise<number> {
  if (!orgId) return 0;
  const row = await db.prepare("SELECT COUNT(*) AS n FROM events WHERE org_id = ?").bind(orgId).first<{ n: number }>();
  return row?.n ?? 0;
}

async function alreadySent(db: D1Database, partnerId: string, step: string) {
  return !!(await db.prepare("SELECT 1 AS ok FROM pilot_emails WHERE partner_id = ? AND step = ?").bind(partnerId, step).first());
}

const SIGN = "\n\nAndrew, Dry Run Cyber";

/**
 * The one nudge (if any) a founding partner gets today. Each step has a three-day window, so a partner who joined
 * long ago isn't sent every step at once, and each step goes out at most once.
 */
async function nextNudge(db: D1Database, f: Founding, pilots: ClientPilot[]): Promise<{ step: string; subject: string; text: string } | null> {
  const t = now();
  const day = Math.floor((t - f.started_at) / DAY);
  const inWindow = (d: number) => day >= d && day < d + 3;
  const paid = await partnerPaid(db, f.partner_id);

  // A client pilot that ends within three days, while the MSP isn't paying yet.
  if (!paid) {
    for (const p of pilots) {
      const left = Math.ceil((p.trial_ends_at - t) / DAY);
      if (left >= 0 && left <= 3 && !(await alreadySent(db, f.partner_id, `ending:${p.org_id}`)))
        return {
          step: `ending:${p.org_id}`,
          subject: `${p.name}'s pilot ends in ${left <= 1 ? "a day" : `${left} days`}`,
          text: `Hi,\n\n${p.name}'s free pilot ends in ${left <= 1 ? "about a day" : `${left} days`}. ${p.learners} ${p.learners === 1 ? "person is" : "people are"} enrolled so far.\n\nTo keep them training, start your partner plan from the portal: $${PLAN.partnerPerLearnerMonth.toFixed(2)} per active learner per month, locked for two years as a founding partner. You set ${p.name}'s price. If you don't, the pilot pauses and their records are kept.${SIGN}`,
        };
    }
  }
  if (inWindow(2) && !(await alreadySent(db, f.partner_id, "d2_play")) && (await orgEvents(db, f.nfr_org_id)) === 0)
    return {
      step: "d2_play",
      subject: "Did your team play Monday yet?",
      text: `Hi,\n\nQuick nudge: nobody on your team has played Monday's shift yet. It takes about twenty minutes, and it's the fastest way to know whether you'd put it in front of a client.\n\nSign in at dryruncyber.com/login and start the shift from your portal.${SIGN}`,
    };
  if (inWindow(5) && f.vetted_at && !(await alreadySent(db, f.partner_id, "d5_client")) && pilots.length === 0)
    return {
      step: "d5_client",
      subject: "Pick your first client pilot",
      text: `Hi,\n\nYou have ${PLAN.pilotClients} free client pilots waiting: ${PLAN.pilotSeats} learners each, free for ${PLAN.pilotDays} days.\n\nThe easiest first pick is a client with a compliance reason: an insurance renewal, HIPAA, or a CMMC deadline. Add them in your portal and their team gets an invite with their own company name in it.\n\nHere's a short note you can send them as is:\n\n"We're piloting a new security awareness training with a few clients, and I'd like you to be one of them. Your team plays a short night shift in the browser, about twenty minutes, with your company's name in it. You get a record of who finished and how they did, which helps with your insurance and compliance paperwork. It's free for 30 days. Want me to set it up for your team this week?"${SIGN}`,
    };
  if (inWindow(10) && !(await alreadySent(db, f.partner_id, "d10_progress"))) {
    const learners = pilots.reduce((n, p) => n + p.learners, 0);
    const active = pilots.filter((p) => p.events > 0).length;
    return {
      step: "d10_progress",
      subject: "Your pilot, ten days in",
      text: `Hi,\n\nTen days in: ${pilots.length} of ${PLAN.pilotClients} client pilots started, ${learners} learners enrolled, and ${active} ${active === 1 ? "client has" : "clients have"} people playing.\n\nIf anything's in the way, reply here, or I'm happy to get on a 15-minute call.${SIGN}`,
    };
  }
  if (inWindow(21) && !(await alreadySent(db, f.partner_id, "d21_feedback")) && pilots.length > 0)
    return {
      step: "d21_feedback",
      subject: "15 minutes on how the pilot's going?",
      text: `Hi,\n\nYour client pilots are three weeks in. Could we do a quick 15-minute call on what's working and what isn't? Reply with a couple of times that suit you.\n\nIt's the one thing I ask of founding partners, and it shapes what I build next.${SIGN}`,
    };
  return null;
}

/** Runs once a day: each founding partner's nudge, then one digest for the owner. */
export async function runPilotDaily(db: D1Database, env: Env) {
  await ensurePilot(db);
  const t = now();
  const { results: founders } = await db
    .prepare("SELECT f.partner_id, f.email, f.nfr_org_id, f.started_at, f.vetted_at, p.name FROM founding_partners f JOIN partners p ON p.id = f.partner_id ORDER BY f.started_at")
    .all<Founding>();
  const sentLines: string[] = [];
  const ending: string[] = [];
  const stalled: string[] = [];
  for (const f of founders ?? []) {
    const pilots = await clientPilots(db, f.partner_id);
    for (const p of pilots) {
      const left = Math.ceil((p.trial_ends_at - t) / DAY);
      if (left >= 0 && left <= 3) ending.push(`${f.name} / ${p.name}: ends in ${left} day${left === 1 ? "" : "s"}, ${p.learners} learners`);
      const quietSince = p.last_ts ?? p.created_at;
      if (left > 3 && t - quietSince > 7 * DAY) stalled.push(`${f.name} / ${p.name}: no play in 7+ days, ${p.learners} learners`);
    }
    const nudge = await nextNudge(db, f, pilots);
    if (!nudge) continue;
    const sent = await sendMail(env, f.email, nudge.subject, nudge.text);
    // Not recorded when the email didn't go out, so tomorrow tries again.
    if (!sent.sent) continue;
    await db.prepare("INSERT OR IGNORE INTO pilot_emails (partner_id, step, sent_at) VALUES (?, ?, ?)").bind(f.partner_id, nudge.step, t).run();
    sentLines.push(`${f.name}: "${nudge.subject}"`);
  }

  // The owner's digest: new applications, who's waiting on a hand review, and pilots that need a push.
  const { results: fresh } = await db
    .prepare("SELECT company, email, status FROM leads WHERE kind = 'partner' AND created_at > ? ORDER BY created_at")
    .bind(t - DAY)
    .all<{ company: string | null; email: string; status: string }>();
  const { results: waiting } = await db
    .prepare("SELECT company, email FROM leads WHERE kind = 'partner' AND status = 'new' ORDER BY created_at")
    .all<{ company: string | null; email: string }>();
  const spots = await foundingSpotsLeft(db);
  const unconfirmed = (founders ?? []).filter((f) => !f.vetted_at);
  const sections: string[] = [];
  if (unconfirmed.length)
    sections.push(
      `Approved instantly, waiting for you to confirm (client pilots locked until you do)\n${unconfirmed
        .map((f) => `- ${f.name} (${f.email}), ${Math.floor((t - f.started_at) / DAY)}d ago`)
        .join("\n")}\nConfirm or decline: https://dryruncyber.com/leads?show=confirm`,
    );
  if (fresh?.length) sections.push(`New partner applications (24h)\n${fresh.map((l) => `- ${l.company ?? "-"} (${l.email}): ${l.status === "approved" ? "approved" : "waiting for you"}`).join("\n")}`);
  if (waiting?.length) sections.push(`Waiting for your review\n${waiting.map((l) => `- ${l.company ?? "-"} (${l.email})`).join("\n")}`);
  if (ending.length) sections.push(`Pilots ending soon\n${ending.map((s) => `- ${s}`).join("\n")}`);
  if (stalled.length) sections.push(`Stalled pilots\n${stalled.map((s) => `- ${s}`).join("\n")}`);
  if (sentLines.length) sections.push(`Nudges sent today\n${sentLines.map((s) => `- ${s}`).join("\n")}`);
  if (sections.length) {
    const body = `${sections.join("\n\n")}\n\nFounding Partner spots left: ${spots} of ${PLAN.foundingPartnerSpots}.\nReview applications: https://dryruncyber.com/leads`;
    for (const to of ownerEmails(env))
      await sendMail(env, to, `Pilot digest: ${unconfirmed.length} to confirm, ${waiting?.length ?? 0} waiting, ${ending.length} ending soon`, body);
  }
  return { founders: founders?.length ?? 0, nudges: sentLines.length, digest: sections.length > 0 };
}
