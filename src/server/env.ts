// Runtime bindings on Cloudflare Workers. Reached through `cloudflare:workers` (externalized by the
// Cloudflare build); absent in plain Vite dev, where every caller degrades gracefully.

export type D1Result<T> = { results: T[]; success: boolean; meta?: { changes?: number } };
export type D1Prepared = {
  bind: (...values: unknown[]) => D1Prepared;
  first: <T = Record<string, unknown>>() => Promise<T | null>;
  all: <T = Record<string, unknown>>() => Promise<D1Result<T>>;
  run: () => Promise<D1Result<unknown>>;
};
export type D1Database = {
  prepare: (sql: string) => D1Prepared;
  batch: (stmts: D1Prepared[]) => Promise<D1Result<unknown>[]>;
};

export type Env = {
  DB?: D1Database;
  RESEND_API_KEY?: string;
  /** Comma-separated emails that can see leads and approve partners. Required: unset, nobody has owner access. */
  OWNER_EMAILS?: string;
  /** Stripe restricted key (rk_…) and webhook signing secret (whsec_…). Set as Worker secrets. */
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  /** Sign in with Microsoft (Entra app registration) and Google (OAuth client). Worker secrets. */
  MS_CLIENT_ID?: string;
  MS_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** ElevenLabs key (Text to Speech), so the owner can record missing voice lines from /admin/voices. Worker secret. */
  ELEVENLABS_API_KEY?: string;
  /** "off" turns off instant approval of partner applications from business emails (everyone waits for a hand review). */
  PILOT_AUTO_APPROVE?: string;
  /** 32 random bytes, base64. Encrypts webhook signing secrets and PSA credentials at rest (src/server/api/webhooks.ts).
   *  Optional for webhooks, required before any PSA billing sync connection can be saved. Worker secret. */
  WEBHOOK_SECRETS_KEY?: string;
  /** Local development only ("1"): lets webhooks point at a receiver on 127.0.0.1. Never set in production. */
  DRC_DEV_LOCAL_WEBHOOKS?: string;
  /** Local development only ("1"): lets an OAuth client's metadata document be served from http://127.0.0.1. Never set in production. */
  DRC_DEV_LOCAL_OAUTH?: string;
  /** Local development only ("1"): lets a PSA connection point at a mock on http://127.0.0.1. Never set in production. */
  DRC_DEV_LOCAL_PSA?: string;
  /** Optional: the UTC hour (0-23) the nightly PSA billing sync runs at. Defaults to 7 (2-3 AM US Eastern). */
  PSA_SYNC_HOUR_UTC?: string;
};

export async function getEnv(): Promise<Env> {
  try {
    const mod = (await import(/* @vite-ignore */ "cloudflare:workers")) as { env?: Env };
    return mod.env ?? {};
  } catch {
    return {};
  }
}

export async function getDb(): Promise<D1Database | null> {
  const db = (await getEnv()).DB ?? null;
  if (db) {
    const { ensureSchema } = await import("@/server/schema");
    await ensureSchema(db);
  }
  return db;
}
