// Session cookie helpers and the "who is calling" lookup every portal route starts with.
import { getDb, getEnv, type D1Database, type Env } from "@/server/env";
import { bad, isLocal } from "@/server/http";
import {
  deleteSession,
  Forbidden,
  loadAccess,
  SESSION_LIMIT,
  sessionUser,
  type Access,
} from "@/server/db";
import { isOwner } from "@/server/billing";

/**
 * The session cookie. The __Host- prefix makes the browser insist on Secure, Path=/ and no Domain, so nothing on
 * another subdomain can set or overwrite it. Browsers treat http://localhost as secure, so local dev works too.
 */
export const COOKIE = "__Host-drc_session";
/** The name used before the __Host- prefix: still read (so nobody is signed out by the change), then reissued. */
export const LEGACY_COOKIE = "drc_session";

export function readCookie(request: Request, name = COOKIE): string | null {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) {
      try {
        return decodeURIComponent(v.join("="));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** The session token from the current cookie, or else from the old one (with a note to reissue it). */
export function readSession(request: Request): { token: string | null; legacy: boolean } {
  const token = readCookie(request, COOKIE);
  if (token) return { token, legacy: false };
  const old = readCookie(request, LEGACY_COOKIE);
  return { token: old || null, legacy: !!old };
}

export function sessionCookie(_request: Request, token: string, maxAge: number): string {
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

/** Clears the old-named cookie (set alongside a new session cookie, and on sign-out). */
export function clearLegacyCookie(request: Request): string {
  const secure = isLocal(request) && new URL(request.url).protocol === "http:" ? "" : "; Secure";
  return `${LEGACY_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

/** Set-Cookie values for a new session: the session itself, and the old-named cookie cleared. */
export function sessionCookies(request: Request, token: string, maxAge: number): string[] {
  return [sessionCookie(request, token, maxAge), clearLegacyCookie(request)];
}

export function clearCookie(request: Request): string {
  return sessionCookie(request, "", 0);
}

/** legacy: the session came in under the old cookie name; /api/me reissues it under the new one. */
export type Ctx = { db: D1Database; env: Env; access: Access | null; token: string | null; legacy?: { maxAge: number } };

/** Database + the signed-in user (if any). Returns a Response when the database isn't bound. */
export async function context(request: Request): Promise<Ctx | Response> {
  const env = await getEnv();
  const db = await getDb();
  if (!db) return bad("The portal database isn't connected here.", 503);
  const { token, legacy } = readSession(request);
  if (!token) return { db, env, access: null, token: null };
  const found = await sessionUser(db, token);
  if (!found) return { db, env, access: null, token };
  const { startedAt, ...user } = found;
  const access = await loadAccess(db, user);
  // Admin and owner sign-ins expire sooner than learners': more power, shorter window.
  const limit = isOwner(env, access)
    ? SESSION_LIMIT.owner
    : access.memberships.some((m) => m.role !== "learner")
      ? SESSION_LIMIT.admin
      : SESSION_LIMIT.learner;
  if (Date.now() - startedAt > limit) {
    await deleteSession(db, token);
    return { db, env, access: null, token: null };
  }
  return { db, env, access, token, ...(legacy ? { legacy: { maxAge: Math.max(60, Math.floor((startedAt + limit - Date.now()) / 1000)) } } : {}) };
}

export async function requireAccess(
  request: Request,
): Promise<(Ctx & { access: Access }) | Response> {
  const ctx = await context(request);
  if (ctx instanceof Response) return ctx;
  if (!ctx.access) return bad("Sign in first.", 401);
  return ctx as Ctx & { access: Access };
}

/** Turns permission errors into 403s; everything else into a logged 500. */
export async function guard(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof Forbidden) return bad(err.message, 403);
    console.error("[portal]", err);
    return bad("Something went wrong.", 500);
  }
}
