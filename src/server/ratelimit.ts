// Fixed-window rate limits kept in D1 (no extra Cloudflare binding needed). Each limit is a key, a window and a
// cap; `take` counts one and says whether it was within the cap. Old windows are swept now and then.
import type { D1Database } from "@/server/env";
import { allowed, retryAfter, windowOf } from "@/server/rules/ratelimit";

let ready = false;
async function ensure(db: D1Database) {
  if (ready) return;
  await db
    .prepare("CREATE TABLE IF NOT EXISTS rate_counters (k TEXT NOT NULL, win INTEGER NOT NULL, n INTEGER NOT NULL, exp INTEGER NOT NULL, PRIMARY KEY (k, win))")
    .run();
  ready = true;
}

export type Limit = { key: string; limit: number; seconds: number };

/** Current count for a limit, without counting. */
export async function peek(db: D1Database, l: Limit): Promise<number> {
  await ensure(db);
  const row = await db
    .prepare("SELECT n FROM rate_counters WHERE k = ? AND win = ?")
    .bind(l.key, windowOf(Date.now(), l.seconds))
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/**
 * Counts one against every limit given, but only if all of them have room: a refused request uses none of them up.
 * Returns null when allowed, or the seconds to wait.
 */
export async function take(db: D1Database, limits: Limit[], count = 1): Promise<number | null> {
  await ensure(db);
  const t = Date.now();
  for (const l of limits) {
    const n = await peek(db, l);
    if (!allowed(n + count - 1, l.limit)) return retryAfter(t, l.seconds);
  }
  await db.batch(
    limits.map((l) =>
      db
        .prepare(
          "INSERT INTO rate_counters (k, win, n, exp) VALUES (?, ?, ?, ?) ON CONFLICT (k, win) DO UPDATE SET n = n + excluded.n",
        )
        .bind(l.key, windowOf(t, l.seconds), count, Math.floor(t / 1000) + l.seconds),
    ),
  );
  // Sweep expired windows about once in fifty calls.
  if (Math.random() < 0.02) await db.prepare("DELETE FROM rate_counters WHERE exp < ?").bind(Math.floor(t / 1000)).run().catch(() => {});
  return null;
}

/** The caller's IP, hashed (never stored raw). "local" in wrangler dev. */
export async function ipKey(request: Request): Promise<string> {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`rl:${ip}`));
  return Array.from(new Uint8Array(digest).slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}
