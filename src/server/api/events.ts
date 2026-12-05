// Turns things that happen in the product into webhook events. Called from the places they happen:
//   learner.enrolled         addLearners (src/server/db.ts): invites, CSV and directory imports all go through it
//   learner.removed          removeMember (src/server/owner.ts): the only place a learner leaves an org today
//   learner.shift_completed  POST /api/events with complete: true, once the completion is recorded
//   client.completed         checked right after each recorded shift completion
//   evidence.ready           with client.completed (the evidence pack now covers everyone), and on the monthly report run
//   client.overdue           a scan (cron every five minutes, at most once an hour; also kicked lazily by API traffic)
// None of these can fail the action that caused them.
import type { D1Database, Env } from "@/server/env";
import { ensureApi } from "@/server/api/store";
import { background, emitSafely, processOutbox, pruneDeliveries } from "@/server/api/webhooks";
import { clientSummaries, iso } from "@/server/api/data";
import { clientReport } from "@/server/report";
import { shiftName } from "@/content/week/order";
import type { EventType } from "@/server/api/core";

const SITE = "https://dryruncyber.com";

async function clientRef(db: D1Database, orgId: string) {
  const o = await db.prepare("SELECT id, name, partner_id FROM orgs WHERE id = ?").bind(orgId).first<{ id: string; name: string; partner_id: string | null }>();
  return o ? { id: o.id, name: o.name, partner_id: o.partner_id } : null;
}

/** Is anyone listening for this event about this org? Saves work on the hot paths when nobody is. */
async function anyListener(db: D1Database, orgId: string, type: EventType): Promise<boolean> {
  await ensureApi(db);
  const r = await db
    .prepare(
      `SELECT w.events FROM webhook_endpoints w JOIN orgs o ON o.id = ?
        WHERE w.active = 1 AND ((w.owner_kind = 'org' AND w.owner_id = o.id) OR (w.owner_kind = 'partner' AND w.owner_id = o.partner_id))`,
    )
    .bind(orgId)
    .all<{ events: string }>();
  return r.results.some((x) => x.events.includes(`"${type}"`));
}

/** Records that `kind` fired for `subject` with this `mark`. False if it already had (so it fires once). */
async function markOnce(db: D1Database, kind: string, subject: string, mark: string): Promise<boolean> {
  const res = await db
    .prepare(
      `INSERT INTO webhook_marks (kind, subject, mark, at) VALUES (?, ?, ?, ?)
       ON CONFLICT (kind, subject) DO UPDATE SET mark = excluded.mark, at = excluded.at WHERE webhook_marks.mark <> excluded.mark`,
    )
    .bind(kind, subject, mark, Date.now())
    .run();
  return !!res.meta?.changes;
}

async function clearMark(db: D1Database, kind: string, subject: string) {
  await db.prepare("DELETE FROM webhook_marks WHERE kind = ? AND subject = ?").bind(kind, subject).run();
}

/* ------------------------------------------------------------------ learners */

export async function learnersEnrolled(db: D1Database, env: Env, orgId: string, users: { id: string; email: string }[]) {
  try {
    if (!users.length) return;
    await ensureApi(db);
    // New people mean the client isn't finished any more; it can complete (and notify) again.
    await clearMark(db, "client.completed", orgId);
    if (!(await anyListener(db, orgId, "learner.enrolled"))) return;
    const client = await clientRef(db, orgId);
    const count = await db.prepare("SELECT COUNT(*) AS n FROM memberships WHERE org_id = ? AND role = 'learner'").bind(orgId).first<{ n: number }>();
    const at = new Date().toISOString();
    for (const u of users)
      await emitSafely(db, env, "learner.enrolled", orgId, {
        client: { id: orgId, name: client?.name ?? null },
        learner: { id: u.id, email: u.email },
        enrolled_at: at,
        active_learners: count?.n ?? null,
      });
  } catch (err) {
    console.error("[webhooks] enrolled", err instanceof Error ? err.message : "error");
  }
}

export async function learnerRemoved(db: D1Database, env: Env, orgId: string, user: { id: string; email: string | null }) {
  try {
    const client = await clientRef(db, orgId);
    const count = await db.prepare("SELECT COUNT(*) AS n FROM memberships WHERE org_id = ? AND role = 'learner'").bind(orgId).first<{ n: number }>();
    await emitSafely(db, env, "learner.removed", orgId, {
      client: { id: orgId, name: client?.name ?? null },
      learner: { id: user.id, email: user.email },
      removed_at: new Date().toISOString(),
      active_learners: count?.n ?? null,
    });
  } catch (err) {
    console.error("[webhooks] removed", err instanceof Error ? err.message : "error");
  }
}

/** After a recorded shift completion: tell listeners, then see if that finished the whole client. */
export async function shiftCompleted(db: D1Database, env: Env, input: { orgId: string; userId: string; shift: string }) {
  try {
    await ensureApi(db);
    const client = await clientRef(db, input.orgId);
    if (!client) return;
    const [summary] = await clientSummaries(db, [input.orgId]);
    if (await anyListener(db, input.orgId, "learner.shift_completed")) {
      const who = await db
        .prepare("SELECT u.email, m.display_name FROM users u LEFT JOIN memberships m ON m.user_id = u.id AND m.org_id = ? AND m.role = 'learner' WHERE u.id = ?")
        .bind(input.orgId, input.userId)
        .first<{ email: string; display_name: string | null }>();
      const required = summary?.program.shifts.some((s) => s.id === input.shift) ?? false;
      await emitSafely(db, env, "learner.shift_completed", input.orgId, {
        client: { id: client.id, name: client.name },
        learner: { id: input.userId, email: who?.email ?? null, name: who?.display_name?.trim() || null },
        shift: { id: input.shift, name: shiftName(input.shift), required },
        completed_at: new Date().toISOString(),
        client_completion_percent: summary?.completion_percent ?? null,
      });
    }
    if (summary && summary.status === "complete") {
      await clientCompleted(db, env, summary);
      // PSA billing sync: note (and close, if chosen) the client's open overdue ticket.
      const { psaCompleted } = await import("@/server/psa/sync");
      await psaCompleted(db, env, input.orgId, summary.learners.total).catch((err) => console.error("[psa] completed", err instanceof Error ? err.message : "error"));
    }
  } catch (err) {
    console.error("[webhooks] shift", err instanceof Error ? err.message : "error");
  }
}

async function clientCompleted(db: D1Database, env: Env, s: Awaited<ReturnType<typeof clientSummaries>>[number]) {
  if (!(await markOnce(db, "client.completed", s.id, `${s.learners.total}:${s.program.shifts.length}`))) return;
  const client = { id: s.id, name: s.name };
  await emitSafely(db, env, "client.completed", s.id, {
    client,
    learners: s.learners.total,
    completed_at: new Date().toISOString(),
    program: s.program,
  });
  await evidenceReady(db, env, s.id, "client_completed");
}

/** The client's evidence pack has something new worth fetching. */
export async function evidenceReady(db: D1Database, env: Env, orgId: string, reason: "client_completed" | "monthly_report") {
  const client = await clientRef(db, orgId);
  if (!client) return;
  await emitSafely(db, env, "evidence.ready", orgId, {
    client: { id: client.id, name: client.name },
    reason,
    generated_at: new Date().toISOString(),
    evidence_pack: { api: `/api/v1/clients/${orgId}/evidence/pack`, portal: `${SITE}/evidence?org=${orgId}` },
    decision_log: { api: `/api/v1/clients/${orgId}/evidence/decisions.csv` },
  });
}

/* ------------------------------------------------------------------ overdue scan */

const SCAN_EVERY_MS = 60 * 60_000;

/**
 * Finds clients that passed their due date with unfinished learners and emits client.overdue once per due date.
 * Only orgs someone subscribed to client.overdue for are looked at. Runs at most once an hour unless forced.
 */
export async function scanOverdue(db: D1Database, env: Env, opts: { force?: boolean; now?: number } = {}): Promise<{ checked: number; emitted: number } | null> {
  await ensureApi(db);
  const now = opts.now ?? Date.now();
  if (!opts.force) {
    const claimed = await db
      .prepare("INSERT INTO api_state (k, v) VALUES ('overdue_scan', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v WHERE api_state.v < ?")
      .bind(now, now - SCAN_EVERY_MS)
      .run();
    if (!claimed.meta?.changes) return null;
  }
  const { results } = await db
    .prepare(
      `SELECT DISTINCT o.id FROM orgs o JOIN webhook_endpoints w
          ON w.active = 1 AND w.events LIKE '%"client.overdue"%'
         AND ((w.owner_kind = 'org' AND w.owner_id = o.id) OR (w.owner_kind = 'partner' AND w.owner_id = o.partner_id))
       ORDER BY o.id LIMIT 2000`,
    )
    .all<{ id: string }>();
  // PSA overdue tickets (src/server/psa/sync.ts) look at their own set of clients, with their own once-per-due-date record.
  const { psaCompleted, psaOverdue, ticketOrgIds } = await import("@/server/psa/sync");
  const hooked = new Set(results.map((r) => r.id));
  const ticketed = new Set(await ticketOrgIds(db).catch(() => [] as string[]));
  const ids = [...new Set([...hooked, ...ticketed])].sort();
  let emitted = 0;
  for (let i = 0; i < ids.length; i += 100) {
    const batch = await clientSummaries(db, ids.slice(i, i + 100), now);
    for (const s of batch) {
      if (ticketed.has(s.id)) {
        try {
          if (s.status === "complete") await psaCompleted(db, env, s.id, s.learners.total, now);
          else if (s.status === "overdue" && s.due_at) {
            const r = await clientReport(db, s.id, now);
            await psaOverdue(db, env, {
              orgId: s.id,
              name: s.name,
              dueAt: s.due_at,
              total: s.learners.total,
              completed: s.learners.completed,
              people: (r?.overdue ?? []).map((p) => ({ email: p.email, name: p.name, behind: p.behind })),
            }, now);
          }
        } catch (err) {
          console.error("[psa] overdue", err instanceof Error ? err.message : "error");
        }
      }
      if (!hooked.has(s.id)) continue;
      if (s.status !== "overdue" || !s.due_at) continue;
      if (!(await markOnce(db, "client.overdue", s.id, s.due_at))) continue;
      const report = await clientReport(db, s.id, now);
      await emitSafely(db, env, "client.overdue", s.id, {
        client: { id: s.id, name: s.name },
        due_at: s.due_at,
        learners: s.learners,
        completion_percent: s.completion_percent,
        unfinished: s.learners.total - s.learners.completed,
        // Who is behind their own schedule, and on which shift (as in the monthly report).
        overdue_learners: (report?.overdue ?? []).slice(0, 200).map((p) => ({ email: p.email, name: p.name, behind_on: p.behind })),
        detected_at: iso(now),
      });
      emitted++;
    }
  }
  return { checked: ids.length, emitted };
}

/** The five-minute tick: retries, the hourly overdue scan (webhooks and PSA tickets), the nightly PSA sync, housekeeping. */
export async function webhookTick(db: D1Database, env: Env) {
  const overdue = await scanOverdue(db, env);
  const out = await processOutbox(db, env, { limit: 100 });
  if (Math.random() < 0.02) await pruneDeliveries(db);
  // Nightly PSA billing sync (once a day per partner, from PSA_SYNC_HOUR_UTC). Never fails the tick.
  const { psaNightly } = await import("@/server/psa/sync");
  const psa = await psaNightly(db, env).catch((err) => {
    console.error("[psa] nightly", err instanceof Error ? err.message : "error");
    return 0;
  });
  return { ...out, overdue, psa };
}

/** Called on API traffic: if the cron isn't running (local dev, or before it's deployed), retries still happen. */
export async function lazyTick(db: D1Database, env: Env) {
  await background(
    (async () => {
      await scanOverdue(db, env);
      await processOutbox(db, env, { limit: 10 });
    })(),
  );
}

/** On the monthly report run: every client someone subscribed to evidence.ready for gets one (a fresh month of record). */
export async function monthlyEvidence(db: D1Database, env: Env): Promise<number> {
  await ensureApi(db);
  const { results } = await db
    .prepare(
      `SELECT DISTINCT o.id FROM orgs o JOIN webhook_endpoints w
          ON w.active = 1 AND w.events LIKE '%"evidence.ready"%'
         AND ((w.owner_kind = 'org' AND w.owner_id = o.id) OR (w.owner_kind = 'partner' AND w.owner_id = o.partner_id))
       ORDER BY o.id LIMIT 5000`,
    )
    .all<{ id: string }>();
  for (const r of results) await evidenceReady(db, env, r.id, "monthly_report");
  return results.length;
}
