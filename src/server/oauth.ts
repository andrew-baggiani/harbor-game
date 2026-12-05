// "Sign in with Microsoft" and "Sign in with Google": OpenID Connect authorization-code flow with PKCE.
// Both sign people in by work email, the same identity the magic link uses.
import { googleDomainOk } from "@/server/rules/domains";
import type { Env } from "@/server/env";
import { isLocal } from "@/server/http";

export type Provider = "microsoft" | "google";
export const PROVIDERS: Provider[] = ["microsoft", "google"];

const STATE_COOKIE = "drc_oauth";
const STATE_PATH = "/api/auth/oauth";

type Cfg = { id: string; secret: string; authorize: string; token: string; scope: string };

function config(env: Env, p: Provider): Cfg | null {
  if (p === "microsoft") {
    if (!env.MS_CLIENT_ID || !env.MS_CLIENT_SECRET) return null;
    // "organizations": work and school accounts only. Personal Microsoft accounts can't sign in.
    return {
      id: env.MS_CLIENT_ID,
      secret: env.MS_CLIENT_SECRET,
      authorize: "https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize",
      token: "https://login.microsoftonline.com/organizations/oauth2/v2.0/token",
      scope: "openid profile email User.Read",
    };
  }
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return null;
  return {
    id: env.GOOGLE_CLIENT_ID,
    secret: env.GOOGLE_CLIENT_SECRET,
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scope: "openid email profile",
  };
}

export function enabledProviders(env: Env): Record<Provider, boolean> {
  return { microsoft: !!config(env, "microsoft"), google: !!config(env, "google") };
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const random = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
async function challenge(verifier: string) {
  return b64url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );
}
function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const part = jwt.split(".")[1] ?? "";
  const json = atob(
    part.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((part.length + 3) % 4),
  );
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(json, (c) => c.charCodeAt(0))));
}

function callbackUrl(request: Request) {
  return `${new URL(request.url).origin}${STATE_PATH}/callback`;
}
function cookie(request: Request, value: string, maxAge: number) {
  const secure = isLocal(request) && new URL(request.url).protocol === "http:" ? "" : "; Secure";
  return `${STATE_COOKIE}=${value}; Path=${STATE_PATH}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

/** imp: the org being imported into, when this is a one-time directory import rather than a sign-in. */
type Pending = { p: Provider; s: string; v: string; n: string; next: string; imp?: string };

/** Build the provider's sign-in URL and the short-lived cookie that ties the callback to this browser. */
export async function startSignIn(
  env: Env,
  request: Request,
  p: Provider,
  next: string,
  importOrg?: string,
): Promise<{ location: string; setCookie: string } | null> {
  const c = config(env, p);
  if (!c) return null;
  const pending: Pending = {
    p,
    s: random(),
    v: random(48),
    n: random(),
    next,
    ...(importOrg ? { imp: importOrg } : {}),
  };
  // A directory import asks for read-only access to the company directory, once; the token is used and thrown away.
  const scope = importOrg ? `${c.scope} ${DIRECTORY_SCOPE[p]}` : c.scope;
  const q = new URLSearchParams({
    client_id: c.id,
    response_type: "code",
    redirect_uri: callbackUrl(request),
    scope,
    state: pending.s,
    nonce: pending.n,
    code_challenge: await challenge(pending.v),
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return {
    location: `${c.authorize}?${q}`,
    setCookie: cookie(request, b64url(new TextEncoder().encode(JSON.stringify(pending))), 600),
  };
}

export const clearPending = (request: Request) => cookie(request, "", 0);

function readPending(request: Request): Pending | null {
  const raw = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith(`${STATE_COOKIE}=`))
    ?.slice(STATE_COOKIE.length + 1);
  if (!raw) return null;
  try {
    const json = atob(
      raw.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((raw.length + 3) % 4),
    );
    const v = JSON.parse(json) as Pending;
    return PROVIDERS.includes(v.p) && v.s && v.v && v.n ? v : null;
  } catch {
    return null;
  }
}

export class SignInError extends Error {
  constructor(
    public code:
      "state" | "denied" | "email" | "hd" | "config" | "failed" | "unchecked" | "api_off" | "not_admin",
    /** What the provider said, shown to the admin so a refusal can be fixed. */
    public detail?: string,
  ) {
    super(code);
  }
}

const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1);

const DIRECTORY_SCOPE: Record<Provider, string> = {
  microsoft: "User.ReadBasic.All",
  google: "https://www.googleapis.com/auth/admin.directory.user.readonly",
};

/** Is this callback a directory import (and for which org)? */
export function pendingImport(request: Request): string | null {
  return readPending(request)?.imp ?? null;
}

export type DirectoryPerson = { email: string; name: string | null };

/** Finish a directory import: same state and code checks as sign-in, then read the directory once. */
export async function finishImport(
  env: Env,
  request: Request,
): Promise<{ orgId: string; provider: Provider; people: DirectoryPerson[] }> {
  const url = new URL(request.url);
  const pending = readPending(request);
  if (!pending?.imp || url.searchParams.get("state") !== pending.s) throw new SignInError("state");
  if (url.searchParams.get("error")) throw new SignInError("denied");
  const code = url.searchParams.get("code");
  const c = config(env, pending.p);
  if (!code || !c) throw new SignInError(c ? "failed" : "config");
  const res = await fetch(c.token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: callbackUrl(request),
      client_id: c.id,
      client_secret: c.secret,
      code_verifier: pending.v,
    }),
  });
  if (!res.ok) throw new SignInError("failed");
  const {
    access_token: token,
    scope: granted,
    id_token: idToken,
  } = (await res.json()) as {
    access_token?: string;
    scope?: string;
    id_token?: string;
  };
  if (!token) throw new SignInError("failed");
  // Google lets the admin untick the directory box on its permission screen; then the token can't read the directory.
  if (
    granted !== undefined &&
    !granted
      .toLowerCase()
      .split(/\s+/)
      .some((g) => g.endsWith(DIRECTORY_SCOPE[pending.p].toLowerCase()))
  )
    throw new SignInError("unchecked");
  const people: DirectoryPerson[] = [];
  const auth = { authorization: `Bearer ${token}` };
  if (pending.p === "microsoft") {
    let next: string | null =
      "https://graph.microsoft.com/v1.0/users?$select=displayName,mail,userPrincipalName&$top=999";
    while (next && people.length < 5000) {
      const r = await fetch(next, { headers: auth });
      if (!r.ok) {
        console.error("[import] microsoft graph", r.status, (await r.text()).slice(0, 500));
        throw new SignInError(r.status === 403 ? "denied" : "failed");
      }
      const j = (await r.json()) as {
        value: { displayName?: string; mail?: string | null; userPrincipalName?: string }[];
        "@odata.nextLink"?: string;
      };
      for (const u of j.value) {
        const upn = (u.userPrincipalName ?? "").toLowerCase();
        if (!upn.includes("@") || upn.includes("#ext#")) continue; // guests belong to other companies
        const mail = (u.mail ?? "").toLowerCase();
        people.push({
          email: mail && domainOf(mail) === domainOf(upn) ? mail : upn,
          name: u.displayName ?? null,
        });
      }
      next = j["@odata.nextLink"] ?? null;
    }
  } else {
    // A super admin can list the whole account ("my_customer"). Any other admin, or a user whose directory sharing is on,
    // can still list their own domain's public view, so fall back to the domain from Google's ID token (the "hd" claim).
    let hd: string | null = null;
    try {
      const claim = idToken ? decodeJwtPayload(idToken).hd : undefined;
      hd = typeof claim === "string" && /^[a-z0-9.-]+$/i.test(claim) ? claim.toLowerCase() : null;
    } catch {
      hd = null;
    }
    let byDomain = false;
    let retry = false;
    let page: string | undefined;
    do {
      retry = false;
      const q = new URLSearchParams({
        ...(byDomain && hd ? { domain: hd } : { customer: "my_customer" }),
        maxResults: "500",
        projection: "basic",
        viewType: "domain_public",
        ...(page ? { pageToken: page } : {}),
      });
      const r = await fetch(`https://admin.googleapis.com/admin/directory/v1/users?${q}`, {
        headers: auth,
      });
      if (!r.ok) {
        const body = await r.text();
        console.error(
          "[import] google directory",
          byDomain ? "domain" : "customer",
          r.status,
          body.slice(0, 500),
        );
        if (
          r.status === 403 &&
          !byDomain &&
          !page &&
          hd &&
          !/accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(body)
        ) {
          byDomain = true;
          retry = true;
          continue;
        }
        let said = "";
        try {
          said = String(
            (JSON.parse(body) as { error?: { message?: string } }).error?.message ?? "",
          );
        } catch {
          said = "";
        }
        const detail =
          `${r.status} ${byDomain ? `(domain ${hd})` : "(account)"}: ${said || body}`.slice(0, 200);
        if (/accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(body))
          throw new SignInError("api_off", detail);
        if (r.status === 403)
          throw new SignInError(
            /not authorized|insufficient/i.test(body) ? "not_admin" : "denied",
            detail,
          );
        throw new SignInError("failed", detail);
      }
      const j = (await r.json()) as {
        users?: { primaryEmail?: string; name?: { fullName?: string }; suspended?: boolean }[];
        nextPageToken?: string;
      };
      for (const u of j.users ?? [])
        if (u.primaryEmail && !u.suspended)
          people.push({ email: u.primaryEmail.toLowerCase(), name: u.name?.fullName ?? null });
      page = j.nextPageToken;
    } while ((retry || page) && people.length < 5000);
  }
  return { orgId: pending.imp, provider: pending.p, people };
}

/** Finish the sign-in: check state, swap the code for tokens, and return a verified work email. */
export async function finishSignIn(
  env: Env,
  request: Request,
): Promise<{ email: string; name: string | null; next: string }> {
  const url = new URL(request.url);
  const pending = readPending(request);
  if (!pending || url.searchParams.get("state") !== pending.s) throw new SignInError("state");
  if (url.searchParams.get("error")) throw new SignInError("denied");
  const code = url.searchParams.get("code");
  if (!code) throw new SignInError("failed");
  const c = config(env, pending.p);
  if (!c) throw new SignInError("config");

  const res = await fetch(c.token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: callbackUrl(request),
      client_id: c.id,
      client_secret: c.secret,
      code_verifier: pending.v,
    }),
  });
  if (!res.ok) throw new SignInError("failed");
  const tokens = (await res.json()) as { access_token?: string; id_token?: string };

  if (pending.p === "google") {
    // The ID token came straight from Google's token endpoint over TLS, so its claims are trusted per OIDC; we still check them.
    if (!tokens.id_token) throw new SignInError("failed");
    const t = decodeJwtPayload(tokens.id_token);
    const okIss = t.iss === "https://accounts.google.com" || t.iss === "accounts.google.com";
    if (!okIss || t.aud !== c.id || t.nonce !== pending.n || Number(t.exp) * 1000 < Date.now())
      throw new SignInError("failed");
    if (t.email_verified !== true || typeof t.email !== "string") throw new SignInError("email");
    // A company address must sign in through that company's Google Workspace (hd claim), not a consumer account.
    if (!googleDomainOk(t.email.toLowerCase(), t.hd)) throw new SignInError("hd");
    return {
      email: t.email.toLowerCase(),
      name: typeof t.name === "string" ? t.name : null,
      next: pending.next,
    };
  }

  // Microsoft: the token's "email" claim can be set to anything by another tenant's admin, so it is never trusted on its own.
  // The user principal name must sit in a domain the tenant has verified; we use it, or the mailbox address when it's in that same domain.
  if (!tokens.access_token) throw new SignInError("failed");
  const me = await fetch(
    "https://graph.microsoft.com/v1.0/me?$select=userPrincipalName,mail,displayName",
    {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    },
  );
  if (!me.ok) throw new SignInError("failed");
  const u = (await me.json()) as {
    userPrincipalName?: string;
    mail?: string | null;
    displayName?: string | null;
  };
  const upn = (u.userPrincipalName ?? "").toLowerCase();
  // Guest accounts (#EXT#) belong to another tenant, so their name proves nothing here.
  if (!upn.includes("@") || upn.includes("#ext#")) throw new SignInError("email");
  const mail = (u.mail ?? "").toLowerCase();
  const email = mail && domainOf(mail) === domainOf(upn) ? mail : upn;
  return { email, name: u.displayName ?? null, next: pending.next };
}
