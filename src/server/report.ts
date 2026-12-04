import type { D1Database, Env } from "@/server/env";
import { sendMail } from "@/server/email";
import { orgProgram, mainCampaign } from "@/server/program";
import { programDone, schedule, PACES } from "@/content/week/program";
import { shiftName } from "@/content/week/order";

// The monthly report: on the 1st, every MSP gets one email covering all its clients, and every direct customer's
// admin gets one for their own team. What finished, who's overdue, what happened last month, what's due next.
// Sent at most once a month per recipient (report_sends), and on demand as a preview from the portal.

const DAY = 86_400_000;
const SITE = "https://dryruncyber.com";

let ready = false;
async function ensureReports(db: D1Database) {
  if (ready) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS report_sends (scope TEXT NOT NULL, month TEXT NOT NULL, email TEXT NOT NULL, sent_at INTEGER NOT NULL, PRIMARY KEY (scope, month, email))").run();
  ready = true;
}

export type ClientReport = {
  orgId: string;
  name: string;
  learners: number;
  finished: number;
  inProgress: number;
  notStarted: number;
  overdue: { email: string; name: string | null; behind: string }[];
  shiftsLastMonth: number;
  decisionsLastMonth: number;
  goodLastMonth: number;
  nextDue: number | null;
  paceLabel: string;
  programShifts: number;
};

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const day = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** One client's month, measured against its own training program. */
export async function clientReport(db: D1Database, orgId: string, now = Date.now()): Promise<ClientReport | null> {
  const org = await db.prepare("SELECT id, name FROM orgs WHERE id = ?").bind(orgId).first<{ id: string; name: string }>();
  if (!org) return null;
  const program = await orgProgram(db, orgId);
  const campaign = await mainCampaign(db, orgId);
  const { results: people } = await db
    .prepare(
      `SELECT m.user_id, u.email, m.display_name, m.created_at FROM memberships m JOIN users u ON u.id = m.user_id
        WHERE m.org_id = ? AND m.role = 'learner'`,
    )
    .bind(orgId)
    .all<{ user_id: string; email: string; display_name: string | null; created_at: number }>();
  const { results: starts } = campaign
    ? await db.prepare("SELECT user_id, created_at FROM assignments WHERE campaign_id = ?").bind(campaign.id).all<{ user_id: string; created_at: number }>()
    : { results: [] as { user_id: string; created_at: number }[] };
  const startBy = new Map(starts.map((s) => [s.user_id, s.created_at]));
  const { results: done } = await db
    .prepare("SELECT DISTINCT user_id, shift FROM events WHERE org_id = ? AND kind = 'shift_complete'")
    .bind(orgId)
    .all<{ user_id: string; shift: string }>();
  const doneBy = new Map<string, string[]>();
  for (const r of done) doneBy.set(r.user_id, [...(doneBy.get(r.user_id) ?? []), r.shift]);
  const { results: active } = await db.prepare("SELECT DISTINCT user_id FROM events WHERE org_id = ?").bind(orgId).all<{ user_id: string }>();
  const activeSet = new Set(active.map((a) => a.user_id));
  const since = now - 30 * DAY;
  const month = await db
    .prepare(
      `SELECT SUM(CASE WHEN kind = 'shift_complete' THEN 1 ELSE 0 END) AS shifts,
              SUM(CASE WHEN kind = 'decision' THEN 1 ELSE 0 END) AS decisions,
              SUM(CASE WHEN kind = 'decision' AND good = 1 THEN 1 ELSE 0 END) AS good
         FROM events WHERE org_id = ? AND ts >= ?`,
    )
    .bind(orgId, since)
    .first<{ shifts: number | null; decisions: number | null; good: number | null }>();

  let finished = 0;
  let inProgress = 0;
  let nextDue: number | null = null;
  const overdue: ClientReport["overdue"] = [];
  for (const p of people) {
    const mine = doneBy.get(p.user_id) ?? [];
    if (programDone(program, mine)) {
      finished++;
      continue;
    }
    if (activeSet.has(p.user_id)) inProgress++;
    const start = startBy.get(p.user_id) ?? p.created_at;
    const late = schedule(program, start).find((s) => !mine.includes(s.id) && s.dueAt < now);
    if (late) overdue.push({ email: p.email, name: p.display_name, behind: shiftName(late.id) });
    const upcoming = schedule(program, start).find((s) => !mine.includes(s.id) && s.dueAt >= now);
    if (upcoming && (nextDue === null || upcoming.dueAt < nextDue)) nextDue = upcoming.dueAt;
  }
  return {
    orgId,
    name: org.name,
    learners: people.length,
    finished,
    inProgress,
    notStarted: people.length - finished - inProgress,
    overdue,
    shiftsLastMonth: month?.shifts ?? 0,
    decisionsLastMonth: month?.decisions ?? 0,
    goodLastMonth: month?.good ?? 0,
    nextDue,
    paceLabel: PACES.find((p) => p.id === program.pace)!.label.toLowerCase(),
    programShifts: program.shifts.length,
  };
}

/** Plain-text and HTML bodies for one recipient covering one or more clients. */
export function renderReport(opts: { greetingName: string; scopeLabel: string; clients: ClientReport[]; portalUrl: string; monthLabel: string }) {
  const { clients } = opts;
  const t = clients.reduce(
    (a, c) => ({ learners: a.learners + c.learners, finished: a.finished + c.finished, overdue: a.overdue + c.overdue.length, decisions: a.decisions + c.decisionsLastMonth, good: a.good + c.goodLastMonth }),
    { learners: 0, finished: 0, overdue: 0, decisions: 0, good: 0 },
  );
  const headline = t.learners
    ? `${t.finished} of ${t.learners} people have finished their training (${pct(t.finished, t.learners)}%). ${t.overdue ? `${t.overdue} ${t.overdue === 1 ? "is" : "are"} overdue.` : "Nobody is overdue."}`
    : "Nobody is enrolled yet. Invite the team and their training starts the day they're invited.";
  const lastMonth = t.decisions ? `Last month: ${t.decisions} decisions made, ${pct(t.good, t.decisions)}% of them the safe call.` : "No training activity in the last 30 days.";

  const textClients = clients
    .map((c) => {
      const lines = [
        `${c.name}`,
        `  ${c.finished}/${c.learners} finished · ${c.inProgress} in progress · ${c.notStarted} not started · program: ${c.programShifts} shifts, ${c.paceLabel}`,
        `  Last 30 days: ${c.shiftsLastMonth} shifts finished, ${c.decisionsLastMonth} decisions${c.decisionsLastMonth ? ` (${pct(c.goodLastMonth, c.decisionsLastMonth)}% safe)` : ""}`,
        c.nextDue ? `  Next due: ${day(c.nextDue)}` : null,
        c.overdue.length ? `  Overdue (${c.overdue.length}): ${c.overdue.slice(0, 8).map((o) => `${o.name ?? o.email} (${o.behind})`).join(", ")}${c.overdue.length > 8 ? ", …" : ""}` : null,
        `  Evidence pack: ${SITE}/evidence?org=${encodeURIComponent(c.orgId)}`,
      ].filter(Boolean);
      return lines.join("\n");
    })
    .join("\n\n");
  const text = `Hi ${opts.greetingName},\n\nYour Dry Run Cyber report for ${opts.monthLabel}${opts.scopeLabel ? `, ${opts.scopeLabel}` : ""}.\n\n${headline}\n${lastMonth}\n\n${textClients}\n\nOne-click reminders for everyone overdue: ${opts.portalUrl}\n\nAndrew, Dry Run Cyber\n(Reply to this email with anything, or "stop" to stop these reports.)`;

  const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch);
  const row = (c: ClientReport) => `
    <tr>
      <td style="padding:14px 12px;border-top:1px solid #23283a;vertical-align:top">
        <div style="font-weight:700;font-size:15px;color:#f4f0e6">${esc(c.name)}</div>
        <div style="font-size:12.5px;color:#8b90a3;margin-top:2px">${c.programShifts} shifts · ${esc(c.paceLabel)}${c.nextDue ? ` · next due ${day(c.nextDue)}` : ""}</div>
        ${c.overdue.length ? `<div style="font-size:12.5px;color:#ff8a7a;margin-top:6px">Overdue: ${c.overdue.slice(0, 6).map((o) => `${esc(o.name ?? o.email)} (${esc(o.behind)})`).join(", ")}${c.overdue.length > 6 ? ", …" : ""}</div>` : ""}
      </td>
      <td style="padding:14px 12px;border-top:1px solid #23283a;text-align:right;vertical-align:top;white-space:nowrap">
        <div style="font-size:20px;font-weight:800;color:${pct(c.finished, c.learners) >= 100 ? "#8fe0b4" : "#f4f0e6"}">${pct(c.finished, c.learners)}%</div>
        <div style="font-size:12px;color:#8b90a3">${c.finished}/${c.learners} finished</div>
      </td>
      <td style="padding:14px 12px;border-top:1px solid #23283a;text-align:right;vertical-align:top;white-space:nowrap;font-size:13px;color:#c9cbd6">
        ${c.decisionsLastMonth} decisions<br><span style="color:#8b90a3">${c.decisionsLastMonth ? `${pct(c.goodLastMonth, c.decisionsLastMonth)}% safe` : "—"}</span><br>
        <a href="${SITE}/evidence?org=${encodeURIComponent(c.orgId)}" style="color:#b98cff">Evidence</a>
      </td>
    </tr>`;
  const html = `<!doctype html><html><body style="margin:0;background:#0b0d12;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <div style="max-width:640px;margin:0 auto;padding:28px 20px;color:#d8d2c4">
    <div style="font-size:11px;letter-spacing:.24em;color:#c4a574">DRY RUN CYBER · ${esc(opts.monthLabel.toUpperCase())}</div>
    <h1 style="font-size:26px;line-height:1.15;color:#f4f0e6;margin:10px 0 6px">${esc(headline)}</h1>
    <p style="margin:0 0 18px;color:#a8a59c">${esc(lastMonth)}${opts.scopeLabel ? ` ${esc(opts.scopeLabel)}.` : ""}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;background:#121521;border-radius:14px">
      ${clients.map(row).join("")}
    </table>
    <p style="margin:22px 0"><a href="${opts.portalUrl}" style="display:inline-block;background:#8b2cf5;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:12px">${t.overdue ? "Send reminders in one click" : "Open the portal"}</a></p>
    <p style="font-size:12px;color:#6f7385">Reply to this email with anything, or "stop" to stop these reports.</p>
  </div></body></html>`;
  return { text, html, headline };
}

const monthKey = (ms: number) => new Date(ms).toISOString().slice(0, 7);
const monthLabel = (ms: number) => new Date(ms - 2 * DAY).toLocaleDateString("en-US", { month: "long", year: "numeric" });

async function alreadySent(db: D1Database, scope: string, month: string, email: string) {
  return !!(await db.prepare("SELECT 1 FROM report_sends WHERE scope = ? AND month = ? AND email = ?").bind(scope, month, email).first());
}

/** Reports for one partner (all clients) sent to the given addresses, or to its admins. */
export async function sendPartnerReport(db: D1Database, env: Env, partnerId: string, opts: { to?: string[]; preview?: boolean; now?: number } = {}) {
  await ensureReports(db);
  const now = opts.now ?? Date.now();
  const partner = await db.prepare("SELECT id, name FROM partners WHERE id = ?").bind(partnerId).first<{ id: string; name: string }>();
  if (!partner) return 0;
  const { results: orgs } = await db.prepare("SELECT id FROM orgs WHERE partner_id = ? ORDER BY name").bind(partnerId).all<{ id: string }>();
  const clients = (await Promise.all(orgs.map((o) => clientReport(db, o.id, now)))).filter((c): c is ClientReport => !!c);
  if (!clients.length) return 0;
  const to =
    opts.to ??
    (
      await db
        .prepare("SELECT DISTINCT u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.partner_id = ? AND m.role = 'partner_admin'")
        .bind(partnerId)
        .all<{ email: string }>()
    ).results.map((r) => r.email);
  const label = monthLabel(now);
  const body = renderReport({ greetingName: partner.name, scopeLabel: `${clients.length} client${clients.length === 1 ? "" : "s"}`, clients, portalUrl: `${SITE}/portal?p=${encodeURIComponent(partnerId)}`, monthLabel: label });
  let sent = 0;
  for (const email of to) {
    if (!opts.preview && (await alreadySent(db, `p:${partnerId}`, monthKey(now), email))) continue;
    await sendMail(env, email, `${opts.preview ? "[Preview] " : ""}Training report, ${label}: ${body.headline}`, body.text, undefined, body.html);
    if (!opts.preview)
      await db.prepare("INSERT OR IGNORE INTO report_sends (scope, month, email, sent_at) VALUES (?, ?, ?, ?)").bind(`p:${partnerId}`, monthKey(now), email, now).run();
    sent++;
  }
  return sent;
}

/** A direct customer's report (no MSP), to its admins or the given addresses. */
export async function sendOrgReport(db: D1Database, env: Env, orgId: string, opts: { to?: string[]; preview?: boolean; now?: number } = {}) {
  await ensureReports(db);
  const now = opts.now ?? Date.now();
  const c = await clientReport(db, orgId, now);
  if (!c || !c.learners) return 0;
  const to =
    opts.to ??
    (
      await db
        .prepare("SELECT DISTINCT u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? AND m.role = 'org_admin'")
        .bind(orgId)
        .all<{ email: string }>()
    ).results.map((r) => r.email);
  const label = monthLabel(now);
  const body = renderReport({ greetingName: c.name, scopeLabel: "", clients: [c], portalUrl: `${SITE}/portal?o=${encodeURIComponent(orgId)}`, monthLabel: label });
  let sent = 0;
  for (const email of to) {
    if (!opts.preview && (await alreadySent(db, `o:${orgId}`, monthKey(now), email))) continue;
    await sendMail(env, email, `${opts.preview ? "[Preview] " : ""}Training report, ${label}: ${body.headline}`, body.text, undefined, body.html);
    if (!opts.preview)
      await db.prepare("INSERT OR IGNORE INTO report_sends (scope, month, email, sent_at) VALUES (?, ?, ?, ?)").bind(`o:${orgId}`, monthKey(now), email, now).run();
    sent++;
  }
  return sent;
}

/** The 1st-of-the-month run: every partner, then every direct customer with people enrolled. */
export async function runMonthlyReports(db: D1Database, env: Env, now = Date.now()) {
  await ensureReports(db);
  const { results: partners } = await db.prepare("SELECT id FROM partners").all<{ id: string }>();
  let sent = 0;
  for (const p of partners) sent += await sendPartnerReport(db, env, p.id, { now }).catch(() => 0);
  const { results: direct } = await db.prepare("SELECT id FROM orgs WHERE partner_id IS NULL").all<{ id: string }>();
  for (const o of direct) sent += await sendOrgReport(db, env, o.id, { now }).catch(() => 0);
  return { partners: partners.length, direct: direct.length, sent };
}

