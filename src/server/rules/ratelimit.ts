// Pure helpers for the D1 fixed-window counters in src/server/ratelimit.ts. No imports, so tests load it directly.

/** The window a moment falls in, for a window of `seconds`. */
export function windowOf(nowMs: number, seconds: number): number {
  return Math.floor(nowMs / 1000 / seconds);
}

/** May one more go through, given the count already in this window? */
export function allowed(count: number, limit: number): boolean {
  return count < limit;
}

/** Seconds until the window that `nowMs` falls in ends (for Retry-After). */
export function retryAfter(nowMs: number, seconds: number): number {
  const end = (windowOf(nowMs, seconds) + 1) * seconds;
  return Math.max(1, Math.ceil(end - nowMs / 1000));
}
