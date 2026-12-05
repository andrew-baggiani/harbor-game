// An append-only record of who did what: sign-ins and every admin or owner action that changed something.
// Rows hold ids and action names, never request bodies, so the log itself holds no learner data beyond who acted.
import { getDb, type D1Database } from "@/server/env";
import { newId, sha256 } from "@/server/crypto";
import { readSession } from "@/server/auth";

let ready: Promise<void> | null = null;

export function ensureAudit(db: D1Database): Promise<void> {
  ready ??= (async () => {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS audit_log (
           id TEXT PRIMARY KEY, at INTEGER NOT NULL, user_id TEXT, email TEXT, area TEXT NOT NULL, action TEXT NOT NULL,
           target TEXT, status INTEGER, ip_hash TEXT
         )`,
      )
      .run();
    await db.prepare("CREATE INDEX IF NOT EXISTS audit_log_at ON audit_log (at)").run();
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

/** One-way hash of the caller's IP: enough to tell two sessions apart, not enough to find anyone. */
async function ipHash(request: Request): Promise<string | null> {
  const ip = request.headers.get("cf-connecting-ip");
  return ip ? (await sha256(`drc-audit:${ip}`)).slice(0, 16) : null;
}

export type AuditEntry = {
  userId: string | null;
  email: string | null;
  area: string;
  action: string;
  target?: string | null;
  status?: number;
};

export async function audit(db: D1Database, request: Request, e: AuditEntry): Promise<void> {
  try {
    await ensureAudit(db);
    await db
      .prepare(
        "INSERT INTO audit_log (id, at, user_id, email, area, action, target, status, ip_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        newId("al_"),
        Date.now(),
        e.userId,
        e.email,
        e.area,
        e.action.slice(0, 60),
        e.target?.slice(0, 200) ?? null,
        e.status ?? null,
        await ipHash(request),
      )
      .run();
  } catch (err) {
    // Never let logging break the action it describes.
    console.error("[audit]", err);
  }
}

/** Portal APIs whose POST { action } changes something an admin or the owner controls. */
const AUDITED = new Set(["leads", "partner", "org", "billing", "voices", "owner"]);
const TARGET_KEYS = [
  "orgId",
  "partnerId",
  "account",
  "id",
  "userId",
  "leadId",
  "status",
  "stage",
  "track",
] as const;

/**
 * Called by the request middleware after an API POST: if it was an admin action, record who did it, to what,
 * and whether it worked. Reads the request body from a clone taken before the handler ran.
 */
export async function auditApiAction(
  request: Request,
  body: Promise<unknown>,
  response: Response,
): Promise<void> {
  const area = new URL(request.url).pathname.split("/")[2] ?? "";
  if (!AUDITED.has(area)) return;
  const b = (await body.catch(() => null)) as Record<string, unknown> | null;
  if (!b || typeof b.action !== "string") return;
  const db = await getDb();
  if (!db) return;
  const { token } = readSession(request);
  const who = token
    ? await db
        .prepare(
          "SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?",
        )
        .bind(await sha256(token))
        .first<{ id: string; email: string }>()
    : null;
  const target = TARGET_KEYS.filter((k) => typeof b[k] === "string" || typeof b[k] === "number")
    .map((k) => `${k}=${String(b[k])}`)
    .join(" ");
  const emails =
    typeof b.emails === "string" ? b.emails.split(/[\s,;]+/).filter(Boolean).length : 0;
  await audit(db, request, {
    userId: who?.id ?? null,
    email: who?.email ?? null,
    area,
    action: b.action,
    target: [target, emails ? `emails=${emails}` : ""].filter(Boolean).join(" ") || null,
    status: response.status,
  });
}
