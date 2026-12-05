// Billing sync and overdue tickets.
//
// Sync: for each mapped client, set the PSA quantity to the client's active learners (the same count /api/v1/usage
// and seats use: learner memberships). Never below 0; unchanged values aren't written. Every client gets a log row
// (old -> new, outcome, PSA status code). A 404 marks the mapping broken (the portal shows an alert); a 401/403 stops
// the run (no point hammering a PSA with bad credentials). Runs nightly from the five-minute cron (once a day per
// partner, at PSA_SYNC_HOUR_UTC or later) and on "Sync now". "Preview changes" reads the same numbers and writes nothing.
//
// Tickets (optional per partner): when a mapped client goes overdue, one ticket per client per due date on the
// chosen board/queue/team with who's unfinished; later scans add a note (at most daily, only when the count moved)
// instead of a second ticket; when the client finishes, a final note, and the ticket is closed if the partner chose that.
import type { D1Database, Env } from "@/server/env";
import { newId } from "@/server/crypto";
import { usageOf } from "@/server/api/data";
import { clientFor, PsaError, type PsaClient } from "@/server/psa/adapters";
import {
  completedNote,
  nightlyDue,
  overdueDetails,
  overdueSummary,
  planQuantity,
  progressNote,
  syncHour,
  type PsaCreds,
} from "@/server/psa/core";
import {
  ensurePsa,
  getConnection,
  listMappings,
  logSync,
  markBroken,
  noteConnectionError,
  openCreds,
  pruneLog,
  type ConnectionRow,
  type LogRow,
  type TicketRow,
} from "@/server/psa/store";

const SITE = "https://dryruncyber.com";
const LOCK_MS = 10 * 60_000;

export async function openClient(env: Env, conn: ConnectionRow): Promise<PsaClient | null> {
  const creds = await openCreds<PsaCreds>(env, conn.creds);
  return creds ? clientFor(env, conn.kind, conn.base_url, creds) : null;
}

const CANT_DECRYPT = "Saved credentials can't be decrypted (the encryption key changed). Reconnect to enter them again.";

/** Active learners per client, for up to any number of orgs (usageOf takes 100 at a time). */
async function counts(db: D1Database, orgIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < orgIds.length; i += 100) for (const u of await usageOf(db, orgIds.slice(i, i + 100))) out.set(u.client_id, u.active_learners);
  return out;
}

export type SyncRow = {
  orgId: string;
  orgName: string;
  company: string | null;
  line: string | null;
  from: number | null;
  to: number;
  outcome: "updated" | "unchanged" | "would_update" | "error" | "skipped";
  httpStatus: number | null;
  message: string | null;
};

export type SyncResult = { runId: string; dryRun: boolean; rows: SyncRow[]; stopped: string | null };

export async function runSync(
  db: D1Database,
  env: Env,
  partnerId: string,
  opts: { dryRun?: boolean; trigger: "nightly" | "manual" | "preview"; now?: number },
): Promise<SyncResult> {
  await ensurePsa(db);
  const now = opts.now ?? Date.now();
  const runId = newId("run_");
  const dryRun = !!opts.dryRun;
  const conn = await getConnection(db, partnerId);
  if (!conn) throw new Error("Connect a PSA first.");
  if (!dryRun) {
    // One sync per partner at a time (a nightly run and a click can't interleave writes).
    const claim = await db
      .prepare("UPDATE psa_connections SET sync_lock_until = ? WHERE partner_id = ? AND (sync_lock_until IS NULL OR sync_lock_until < ?)")
      .bind(now + LOCK_MS, partnerId, now)
      .run();
    if (!claim.meta?.changes) throw new Error("A sync is already running. Try again in a minute.");
  }
  const rows: SyncRow[] = [];
  let stopped: string | null = null;
  try {
    const client = await openClient(env, conn);
    const mappings = await listMappings(db, partnerId);
    if (!client) stopped = CANT_DECRYPT;
    const learners = await counts(db, mappings.map((m) => m.org_id));
    for (const m of mappings) {
      const base = { orgId: m.org_id, orgName: m.org_name, company: m.company_name, line: m.line_name };
      const target = learners.get(m.org_id) ?? 0;
      if (stopped || !client) {
        rows.push({ ...base, from: m.last_qty, to: target, outcome: "skipped", httpStatus: null, message: stopped });
        continue;
      }
      const ref = { companyId: m.company_id, agreementId: m.agreement_id, lineId: m.line_id };
      let from: number | null = null;
      try {
        from = await client.readQuantity(ref);
        const plan = planQuantity(from, target);
        if (plan.action === "unchanged") {
          rows.push({ ...base, from, to: plan.to, outcome: "unchanged", httpStatus: 200, message: null });
          if (!dryRun) {
            await db.prepare("UPDATE psa_mappings SET last_qty = ?, last_synced_at = ? WHERE id = ?").bind(plan.to, now, m.id).run();
            if (m.broken_at) await markBroken(db, m.id, null);
          }
          continue;
        }
        if (dryRun) {
          rows.push({ ...base, from, to: plan.to, outcome: "would_update", httpStatus: null, message: null });
          continue;
        }
        const status = await client.writeQuantity(ref, from, plan.to);
        rows.push({ ...base, from, to: plan.to, outcome: "updated", httpStatus: status, message: null });
        await db.prepare("UPDATE psa_mappings SET last_qty = ?, last_synced_at = ? WHERE id = ?").bind(plan.to, now, m.id).run();
        if (m.broken_at) await markBroken(db, m.id, null);
      } catch (err) {
        const e = err instanceof PsaError ? err : new PsaError("Unexpected error talking to the PSA.", null, "network");
        rows.push({ ...base, from, to: target, outcome: "error", httpStatus: e.status, message: e.message });
        if (!dryRun && e.code === "not_found") await markBroken(db, m.id, e.message);
        if (e.code === "auth" || e.code === "forbidden" || e.code === "refused") stopped = e.message;
      }
    }
    if (!dryRun) {
      const updated = rows.filter((r) => r.outcome === "updated").length;
      const errors = rows.filter((r) => r.outcome === "error" || r.outcome === "skipped").length;
      const summary = rows.length ? `${updated} updated, ${rows.filter((r) => r.outcome === "unchanged").length} unchanged${errors ? `, ${errors} failed` : ""}` : "No clients mapped yet";
      await logSync(
        db,
        partnerId,
        rows.map<Omit<LogRow, "id">>((r) => ({
          run_id: runId,
          trigger: opts.trigger,
          org_id: r.orgId,
          org_name: r.orgName,
          at: now,
          old_qty: r.from,
          new_qty: r.to,
          outcome: r.outcome === "would_update" ? "updated" : r.outcome,
          http_status: r.httpStatus,
          message: r.message,
        })),
      );
      await db.prepare("UPDATE psa_connections SET last_sync_at = ?, last_sync_summary = ? WHERE partner_id = ?").bind(now, summary, partnerId).run();
      await noteConnectionError(db, partnerId, stopped);
    }
  } finally {
    if (!dryRun) await db.prepare("UPDATE psa_connections SET sync_lock_until = NULL WHERE partner_id = ?").bind(partnerId).run();
  }
  return { runId, dryRun, rows, stopped };
}

/** From the five-minute cron: partners whose nightly sync is due get one (a few per tick, the rest next tick). */
export async function psaNightly(db: D1Database, env: Env, now = Date.now()): Promise<number> {
  await ensurePsa(db);
  const { due, day } = nightlyDue(now, syncHour(env.PSA_SYNC_HOUR_UTC), null);
  if (!due) return 0;
  const { results } = await db
    .prepare("SELECT partner_id FROM psa_connections WHERE enabled = 1 AND (last_sync_day IS NULL OR last_sync_day <> ?) ORDER BY partner_id LIMIT 5")
    .bind(day)
    .all<{ partner_id: string }>();
  let ran = 0;
  for (const r of results) {
    // Claim the day first, so two ticks never both run it.
    const claim = await db
      .prepare("UPDATE psa_connections SET last_sync_day = ? WHERE partner_id = ? AND (last_sync_day IS NULL OR last_sync_day <> ?)")
      .bind(day, r.partner_id, day)
      .run();
    if (!claim.meta?.changes) continue;
    try {
      await runSync(db, env, r.partner_id, { trigger: "nightly", now });
      ran++;
    } catch (err) {
      console.error("[psa] nightly", err instanceof Error ? err.message : "error");
    }
  }
  if (Math.random() < 0.05) await pruneLog(db, now);
  return ran;
}

/* ------------------------------------------------------------------ tickets */

type Ticketing = { conn: ConnectionRow; client: PsaClient; companyId: string };

/** The partner's ticket settings and PSA company for this client, when ticketing is on and the client is mapped. */
async function ticketing(db: D1Database, env: Env, orgId: string): Promise<Ticketing | null> {
  await ensurePsa(db);
  const row = await db
    .prepare(
      `SELECT c.partner_id, m.company_id FROM orgs o JOIN psa_connections c ON c.partner_id = o.partner_id AND c.tickets_enabled = 1 AND c.enabled = 1
         JOIN psa_mappings m ON m.partner_id = c.partner_id AND m.org_id = o.id WHERE o.id = ?`,
    )
    .bind(orgId)
    .first<{ partner_id: string; company_id: string }>();
  if (!row) return null;
  const conn = await getConnection(db, row.partner_id);
  const client = conn ? await openClient(env, conn) : null;
  return conn && client ? { conn, client, companyId: row.company_id } : null;
}

/** Orgs the overdue scan should look at for tickets: mapped clients of partners with ticketing on, and any with an open ticket. */
export async function ticketOrgIds(db: D1Database): Promise<string[]> {
  await ensurePsa(db);
  const { results } = await db
    .prepare(
      `SELECT m.org_id AS id FROM psa_mappings m JOIN psa_connections c ON c.partner_id = m.partner_id AND c.tickets_enabled = 1 AND c.enabled = 1
       UNION SELECT org_id AS id FROM psa_tickets WHERE state = 'open' LIMIT 2000`,
    )
    .all<{ id: string }>();
  return results.map((r) => r.id);
}

export type OverdueInput = {
  orgId: string;
  name: string;
  dueAt: string;
  total: number;
  completed: number;
  people: { email: string; name: string | null; behind: string }[];
};

const DAY_MS = 86_400_000;

/** A client is overdue: open a ticket, or note the existing one for this due date (never a duplicate). */
export async function psaOverdue(db: D1Database, env: Env, o: OverdueInput, now = Date.now()): Promise<"created" | "noted" | "none" | "error"> {
  const t = await ticketing(db, env, o.orgId).catch(() => null);
  if (!t) return "none";
  const partnerId = t.conn.partner_id;
  const unfinished = o.total - o.completed;
  // Claim the (partner, client, due date) slot first: a concurrent scan can't open a second ticket.
  const id = newId("pt_");
  const claim = await db
    .prepare("INSERT INTO psa_tickets (id, partner_id, org_id, due_at, state, unfinished, created_at, updated_at) VALUES (?, ?, ?, ?, 'error', ?, ?, ?) ON CONFLICT DO NOTHING")
    .bind(id, partnerId, o.orgId, o.dueAt, unfinished, now, now)
    .run();
  const row = await db.prepare("SELECT * FROM psa_tickets WHERE partner_id = ? AND org_id = ? AND due_at = ?").bind(partnerId, o.orgId, o.dueAt).first<TicketRow>();
  if (!row) return "error";
  const fresh = !!claim.meta?.changes;
  try {
    if (fresh || (row.state === "error" && !row.psa_ticket_id)) {
      const facts = { clientName: o.name, dueAt: o.dueAt, total: o.total, completed: o.completed, people: o.people, link: `${SITE}/portal?o=${encodeURIComponent(o.orgId)}` };
      const ticketId = await t.client.createTicket({
        companyId: t.companyId,
        boardId: t.conn.ticket_board_id,
        priorityId: t.conn.ticket_priority_id,
        summary: overdueSummary(facts),
        details: overdueDetails(facts),
      });
      if (!ticketId) throw new PsaError("The PSA didn't return a ticket number.", null, "bad_request");
      await db.prepare("UPDATE psa_tickets SET psa_ticket_id = ?, state = 'open', last_error = NULL, updated_at = ? WHERE id = ?").bind(ticketId, now, row.id).run();
      return "created";
    }
    if (row.state !== "open" || !row.psa_ticket_id) return "none";
    // Same due date again: a note, not a ticket. At most daily, and only when the number moved.
    if (row.unfinished === unfinished || (row.last_note_at ?? row.created_at) > now - DAY_MS) return "none";
    await t.client.addNote(row.psa_ticket_id, progressNote(o));
    await db.prepare("UPDATE psa_tickets SET notes = notes + 1, unfinished = ?, last_note_at = ?, updated_at = ? WHERE id = ?").bind(unfinished, now, now, row.id).run();
    return "noted";
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 300) : "error";
    await db.prepare("UPDATE psa_tickets SET last_error = ?, updated_at = ? WHERE id = ?").bind(msg, now, row.id).run();
    return "error";
  }
}

/** The client finished: final note on every open ticket, and close it if the partner chose that. */
export async function psaCompleted(db: D1Database, env: Env, orgId: string, total: number, now = Date.now()): Promise<number> {
  await ensurePsa(db);
  const { results } = await db.prepare("SELECT * FROM psa_tickets WHERE org_id = ? AND state = 'open' AND psa_ticket_id IS NOT NULL").bind(orgId).all<TicketRow>();
  if (!results.length) return 0;
  let done = 0;
  for (const row of results) {
    const conn = await getConnection(db, row.partner_id);
    const client = conn ? await openClient(env, conn) : null;
    if (!conn || !client) continue;
    // Claim it: the completion hook and the hourly scan can both see the client finish at the same moment.
    const claim = await db.prepare("UPDATE psa_tickets SET state = 'closing', updated_at = ? WHERE id = ? AND state = 'open'").bind(now, row.id).run();
    if (!claim.meta?.changes) continue;
    try {
      await client.addNote(row.psa_ticket_id!, completedNote({ total }));
      const closed = conn.close_on_complete ? await client.closeTicket(row.psa_ticket_id!, conn.ticket_board_id) : false;
      await db
        .prepare("UPDATE psa_tickets SET state = ?, notes = notes + 1, unfinished = 0, last_note_at = ?, last_error = NULL, updated_at = ? WHERE id = ?")
        .bind(closed ? "closed" : "completed_noted", now, now, row.id)
        .run();
      done++;
    } catch (err) {
      // Back to open, so the next scan tries again.
      await db.prepare("UPDATE psa_tickets SET state = 'open', last_error = ?, updated_at = ? WHERE id = ?").bind(err instanceof Error ? err.message.slice(0, 300) : "error", now, row.id).run();
    }
  }
  return done;
}
