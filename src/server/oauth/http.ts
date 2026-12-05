// The OAuth endpoints for AI assistants (Claude, ChatGPT, Grok and any MCP client): discovery documents,
// registration, authorize, token and revocation. The consent screen itself is /connect (src/routes/connect.tsx) with
// its API at /api/oauth/consent (src/routes/api/oauth.consent.ts), which uses the portal's normal sign-in.
//
// None of these read cookies (except the consent API), none put a secret in a URL other than the authorization code
// in the redirect back to the client, and no code, token or secret is ever logged.
import { getDb, getEnv } from "@/server/env";
import { sha256 } from "@/server/crypto";
import { audit } from "@/server/audit";
import { rateLimit } from "@/server/api/store";
import { take } from "@/server/ratelimit";
import {
  ACCESS_TTL_SECONDS,
  authorizationServerMetadata,
  basicCredentials,
  canonicalResource,
  checkRedirectUri,
  grantedScopes,
  isCodeChallenge,
  matchRedirectUri,
  mcpResource,
  narrowScopes,
  protectedResourceMetadata,
  resourceMatches,
  verifyPkce,
  withParams,
} from "@/server/oauth/core";
import { clientAuthenticates, findClient, grantById, issueTokens, redeemCode, registerClient, revokeGrant, revokeToken, saveRequest, spendRefresh, stillAdmin, type OAuthClient } from "@/server/oauth/store";

const NO_STORE = { "cache-control": "no-store", pragma: "no-cache" };

function jsonOut(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", ...NO_STORE, ...headers } });
}
/** RFC 6749 5.2 error response. */
const oauthError = (error: string, description: string, status = 400, headers: Record<string, string> = {}) => jsonOut({ error, error_description: description }, status, headers);

async function ipKey(request: Request): Promise<string> {
  const ip = request.headers.get("cf-connecting-ip");
  return ip ? (await sha256(`drc-oauth:${ip}`)).slice(0, 16) : "local";
}

/* ------------------------------------------------------------------ discovery */

export function protectedResource(request: Request): Response {
  return jsonOut(protectedResourceMetadata(new URL(request.url).origin), 200, { "cache-control": "public, max-age=300" });
}
export function authorizationServer(request: Request): Response {
  return jsonOut(authorizationServerMetadata(new URL(request.url).origin), 200, { "cache-control": "public, max-age=300" });
}

/* ------------------------------------------------------------------ registration (RFC 7591) */

export async function register(request: Request): Promise<Response> {
  if (request.method !== "POST") return oauthError("invalid_request", "Use POST with a JSON body.", 405, { allow: "POST" });
  const db = await getDb();
  if (!db) return oauthError("temporarily_unavailable", "The database isn't connected here.", 503);
  if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) return oauthError("invalid_client_metadata", "Content-Type must be application/json.");
  const ip = await ipKey(request);
  const rl = await rateLimit(db, `oauth_reg:${ip}`, Date.now(), 20);
  if (!rl.allowed) return oauthError("invalid_request", "Too many registrations from here. Try again in a minute.", 429, { "retry-after": "60" });
  // On top of the per-minute burst: a daily cap per network and an hourly cap overall, so client rows can't be
  // mass-created (unused ones are pruned after a day, but they still cost writes and storage until then).
  const wait = await take(db, [
    { key: `oauth:reg:day:${ip}`, limit: 200, seconds: 86400 },
    { key: "oauth:reg:all", limit: 2000, seconds: 3600 },
  ]);
  if (wait !== null) return oauthError("invalid_request", "Too many client registrations right now. Try again later.", 429, { "retry-after": String(wait) });
  const text = await request.text();
  if (text.length > 16 * 1024) return oauthError("invalid_client_metadata", "Client metadata is too large.");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return oauthError("invalid_client_metadata", "The body isn't valid JSON.");
  }
  const out = await registerClient(db, body, ip);
  if (!out.ok) return oauthError(out.error, out.reason);
  return jsonOut(
    {
      client_id: out.client.id,
      client_id_issued_at: Math.floor(out.issuedAt / 1000),
      ...(out.secret ? { client_secret: out.secret, client_secret_expires_at: 0 } : {}),
      client_name: out.meta.client_name,
      ...(out.meta.client_uri ? { client_uri: out.meta.client_uri } : {}),
      redirect_uris: out.meta.redirect_uris,
      grant_types: out.meta.grant_types,
      response_types: ["code"],
      token_endpoint_auth_method: out.meta.token_endpoint_auth_method,
      scope: "read",
    },
    201,
  );
}

/* ------------------------------------------------------------------ authorize */

/** Errors we can't send back to the client (unknown client, unregistered redirect): shown on our own page instead. */
const stop = (code: string) => new Response(null, { status: 302, headers: { location: `/connect?error=${code}`, ...NO_STORE } });

/**
 * GET /oauth/authorize. Validates the client and redirect URI first (never redirecting anywhere unregistered), then
 * the rest of the request, then parks it and sends the browser to the consent screen.
 */
export async function authorize(request: Request): Promise<Response> {
  const db = await getDb();
  if (!db) return new Response("The database isn't connected here.", { status: 503 });
  const env = await getEnv();
  const url = new URL(request.url);
  const q = url.searchParams;
  const origin = url.origin;
  const found = await findClient(db, env, q.get("client_id"));
  if (!found.client) return stop("client");
  const client = found.client;
  let redirectUri = q.get("redirect_uri");
  if (!redirectUri && client.redirectUris.length === 1) redirectUri = client.redirectUris[0];
  if (!redirectUri || !checkRedirectUri(redirectUri).ok || !matchRedirectUri(redirectUri, client.redirectUris)) return stop("redirect");

  const state = q.get("state");
  const back = (error: string, description: string) =>
    new Response(null, { status: 302, headers: { location: withParams(redirectUri!, { error, error_description: description, state, iss: origin }), ...NO_STORE } });
  if (q.get("response_type") !== "code") return back("unsupported_response_type", "Only response_type=code is supported.");
  if (q.get("code_challenge_method") !== "S256") return back("invalid_request", "PKCE with code_challenge_method=S256 is required.");
  if (!isCodeChallenge(q.get("code_challenge"))) return back("invalid_request", "code_challenge is missing or malformed.");
  const resources = q.getAll("resource");
  if (resources.length > 1 || !resourceMatches(resources[0], origin)) return back("invalid_target", `The only resource here is ${mcpResource(origin)}.`);
  if (state && state.length > 1024) return back("invalid_request", "state is too long.");

  const id = await saveRequest(db, {
    clientId: client.id,
    redirectUri,
    state,
    codeChallenge: q.get("code_challenge")!,
    scopes: grantedScopes(q.get("scope")),
    resource: canonicalResource(mcpResource(origin))!,
  });
  return new Response(null, { status: 302, headers: { location: `/connect?request=${encodeURIComponent(id)}`, ...NO_STORE } });
}

/* ------------------------------------------------------------------ token */

type Form = URLSearchParams;

async function readForm(request: Request): Promise<Form | null> {
  if (!/^application\/x-www-form-urlencoded\b/i.test(request.headers.get("content-type") ?? "")) return null;
  const text = await request.text();
  if (text.length > 8 * 1024) return null;
  return new URLSearchParams(text);
}

/** Identify and authenticate the client: HTTP Basic, client_secret in the form, or a public client's client_id alone. */
async function authenticateClient(request: Request, form: Form): Promise<{ client: OAuthClient } | { error: Response }> {
  const db = (await getDb())!;
  const env = await getEnv();
  const basic = basicCredentials(request.headers.get("authorization"));
  const id = basic?.id ?? form.get("client_id");
  const secret = basic?.secret ?? (form.get("client_secret") || null);
  if (basic && form.get("client_id") && form.get("client_id") !== basic.id) return { error: oauthError("invalid_request", "client_id in the body and the Authorization header differ.") };
  const found = await findClient(db, env, id, { refresh: false });
  const fail = () => ({ error: oauthError("invalid_client", "Client authentication failed.", 401, basic ? { "www-authenticate": 'Basic realm="Dry Run Cyber OAuth"' } : {}) });
  if (!found.client) return fail();
  if (!(await clientAuthenticates(found.client, secret))) return fail();
  return { client: found.client };
}

const tokenResponse = (t: { access: string; refresh: string }, scopes: string[]) =>
  jsonOut({ access_token: t.access, token_type: "Bearer", expires_in: ACCESS_TTL_SECONDS, refresh_token: t.refresh, scope: scopes.join(" ") });

export async function token(request: Request): Promise<Response> {
  if (request.method !== "POST") return oauthError("invalid_request", "Use POST.", 405, { allow: "POST" });
  const db = await getDb();
  if (!db) return oauthError("temporarily_unavailable", "The database isn't connected here.", 503);
  const origin = new URL(request.url).origin;
  const rl = await rateLimit(db, `oauth_tok:${await ipKey(request)}`, Date.now(), 120);
  if (!rl.allowed) return oauthError("invalid_request", "Too many token requests from here. Try again in a minute.", 429, { "retry-after": "60" });
  const form = await readForm(request);
  if (!form) return oauthError("invalid_request", "Send the token request as application/x-www-form-urlencoded.");
  const auth = await authenticateClient(request, form);
  if ("error" in auth) return auth.error;
  const client = auth.client;
  const resource = form.get("resource");
  if (form.getAll("resource").length > 1 || !resourceMatches(resource, origin)) return oauthError("invalid_target", `The only resource here is ${mcpResource(origin)}.`);

  const grantType = form.get("grant_type");
  if (grantType === "authorization_code") {
    const redeemed = await redeemCode(db, form.get("code"));
    if (!redeemed.ok) return oauthError("invalid_grant", redeemed.reason === "reused" ? "That code was already used; the connection it made has been revoked." : "The code is invalid or expired.");
    const c = redeemed.row;
    const bad = async (why: string) => {
      await revokeGrant(db, c.grant_id, "system", why);
      return oauthError("invalid_grant", why);
    };
    if (c.client_id !== client.id) return bad("The code was issued to another client.");
    if (form.get("redirect_uri") !== c.redirect_uri) return bad("redirect_uri doesn't match the authorization request.");
    if (!(await verifyPkce(form.get("code_verifier"), c.code_challenge))) return bad("PKCE verification failed.");
    if (resource && canonicalResource(resource) !== c.resource) return bad("resource doesn't match the authorization request.");
    const grant = await grantById(db, c.grant_id);
    if (!grant || grant.revoked_at) return oauthError("invalid_grant", "That connection was revoked.");
    const scopes = JSON.parse(grant.scopes) as string[];
    const t = await issueTokens(db, grant.id, scopes);
    await audit(db, request, { userId: grant.user_id, email: grant.user_email, area: "oauth", action: "token.issue", target: `grant=${grant.id} ${grant.owner_kind}=${grant.owner_id} client=${grant.client_name.slice(0, 60)}`, status: 200 });
    return tokenResponse(t, scopes);
  }
  if (grantType === "refresh_token") {
    const spent = await spendRefresh(db, form.get("refresh_token"));
    if (!spent.ok) {
      return oauthError("invalid_grant", spent.reason === "reused" ? "That refresh token was already used, so the connection has been revoked. Connect again." : "The refresh token is invalid, expired or revoked.");
    }
    const grant = await grantById(db, spent.grantId);
    if (!grant || grant.revoked_at) return oauthError("invalid_grant", "That connection was revoked.");
    if (grant.client_id !== client.id) {
      await revokeGrant(db, grant.id, "system", "refresh token presented by another client");
      return oauthError("invalid_grant", "The refresh token was issued to another client.");
    }
    if (resource && canonicalResource(resource) !== grant.resource) return oauthError("invalid_target", "resource doesn't match the connection.");
    if (!(await stillAdmin(db, grant.user_id, { kind: grant.owner_kind, id: grant.owner_id }))) {
      await revokeGrant(db, grant.id, "system", "the person who connected it is no longer an admin");
      return oauthError("invalid_grant", "The person who connected this is no longer an admin of that workspace.");
    }
    const scopes = narrowScopes(form.get("scope"), spent.scopes);
    if (!scopes) return oauthError("invalid_scope", "A refresh can't add scopes.");
    return tokenResponse(await issueTokens(db, grant.id, scopes), scopes);
  }
  return oauthError("unsupported_grant_type", "grant_type must be authorization_code or refresh_token.");
}

/* ------------------------------------------------------------------ revocation (RFC 7009) */

export async function revoke(request: Request): Promise<Response> {
  if (request.method !== "POST") return oauthError("invalid_request", "Use POST.", 405, { allow: "POST" });
  const db = await getDb();
  if (!db) return oauthError("temporarily_unavailable", "The database isn't connected here.", 503);
  const form = await readForm(request);
  if (!form) return oauthError("invalid_request", "Send the request as application/x-www-form-urlencoded.");
  const auth = await authenticateClient(request, form);
  if ("error" in auth) return auth.error;
  await revokeToken(db, form.get("token"), auth.client.id);
  // Always 200, whether or not the token existed (RFC 7009 2.2).
  return new Response(null, { status: 200, headers: NO_STORE });
}
