// OAuth 2.1 for the MCP server: the rules with no database or runtime bindings, so they can be unit tested with plain
// Node (core.test.ts). PKCE, redirect URI checks and matching, resource indicators (audience), scopes, token formats,
// client metadata validation (Dynamic Client Registration and Client ID Metadata Documents) and the metadata documents.
// Follows the MCP authorization spec (2026-07-28): RFC 9728, RFC 8414, RFC 7591, RFC 8707, RFC 9207, RFC 7009, and
// the OAuth Client ID Metadata Document draft.
import { isPrivateAddress, sha256Hex, timingSafeEqual } from "../api/core.ts";

/* ------------------------------------------------------------------ lifetimes */

export const TTL = {
  /** A pending authorization request: from the client's redirect to the person's decision. */
  request: 15 * 60_000,
  /** An authorization code: exchanged straight away by every client. */
  code: 5 * 60_000,
  /** Access tokens are short-lived; clients refresh. */
  access: 60 * 60_000,
  /** A refresh token, renewed on every rotation, so a connection lives while it's used. */
  refresh: 30 * 24 * 60 * 60_000,
  /** A cached Client ID Metadata Document: at least 5 minutes, at most a day, otherwise what the host says. */
  cimdMin: 5 * 60_000,
  cimdMax: 24 * 60 * 60_000,
  cimdDefault: 60 * 60_000,
} as const;

export const ACCESS_TTL_SECONDS = TTL.access / 1000;

/* ------------------------------------------------------------------ tokens */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
function randomChars(n: number): string {
  let out = "";
  while (out.length < n) {
    for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) {
      if (b >= 248) continue; // no modulo bias
      out += ALPHABET[b % 62];
      if (out.length === n) break;
    }
  }
  return out;
}

/** Prefixes make every credential easy to spot in code, logs and secret scanners. */
export const PREFIX = { access: "drc_at_", refresh: "drc_rt_", code: "drc_ac_", request: "drc_ar_", client: "drc_client_", secret: "drc_cs_" } as const;
type Kind = keyof typeof PREFIX;
const BODY = 43; // about 256 bits

/** A new opaque credential of this kind. Only its SHA-256 is ever stored. */
export function newCredential(kind: Kind): string {
  return PREFIX[kind] + randomChars(kind === "client" ? 24 : BODY);
}
export function isCredential(kind: Kind, value: unknown): value is string {
  if (typeof value !== "string") return false;
  const n = kind === "client" ? 24 : BODY;
  return value.length === PREFIX[kind].length + n && value.startsWith(PREFIX[kind]) && /^[A-Za-z0-9]+$/.test(value.slice(PREFIX[kind].length));
}
/** What the database keeps. The values are long and random, so a plain SHA-256 is enough. */
export const hashCredential = (value: string) => sha256Hex(value);

/** Random salt for a credential's pseudonyms (hex). */
export function newSalt(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/* ------------------------------------------------------------------ PKCE (RFC 7636), S256 only */

const VERIFIER_RE = /^[A-Za-z0-9\-._~]{43,128}$/;
const CHALLENGE_RE = /^[A-Za-z0-9\-_]{43}$/;

export function isCodeChallenge(value: unknown): value is string {
  return typeof value === "string" && CHALLENGE_RE.test(value);
}
export function isCodeVerifier(value: unknown): value is string {
  return typeof value === "string" && VERIFIER_RE.test(value);
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function s256(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

/** BASE64URL(SHA256(verifier)) == challenge, compared in constant time. Only S256 exists here. */
export async function verifyPkce(verifier: unknown, challenge: string): Promise<boolean> {
  if (!isCodeVerifier(verifier) || !isCodeChallenge(challenge)) return false;
  return timingSafeEqual(await s256(verifier), challenge);
}

/* ------------------------------------------------------------------ redirect URIs */

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]", "localhost"]);
const MAX_URI = 512;

export type RedirectCheck = { ok: true; uri: string } | { ok: false; reason: string };

/**
 * What a client may register as a redirect URI: https, or http on a loopback address (native apps and Claude Code,
 * RFC 8252). No fragments, no credentials, no custom schemes (the MCP spec allows only https and localhost).
 */
export function checkRedirectUri(raw: unknown): RedirectCheck {
  if (typeof raw !== "string" || !raw || raw.length > MAX_URI) return { ok: false, reason: "redirect_uri must be a URL of at most 512 characters." };
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, reason: "redirect_uri isn't a valid URL." };
  }
  if (raw.includes("#") || u.hash) return { ok: false, reason: "redirect_uri must not have a fragment." };
  if (u.username || u.password) return { ok: false, reason: "redirect_uri must not contain credentials." };
  if (u.protocol === "https:") {
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (!u.hostname.includes(".") && !LOOPBACK_HOSTS.has(u.hostname)) return { ok: false, reason: "redirect_uri must use a full hostname." };
    if (isPrivateAddress(host) && !LOOPBACK_HOSTS.has(u.hostname)) return { ok: false, reason: "redirect_uri points at a private address." };
    return { ok: true, uri: raw };
  }
  if (u.protocol === "http:" && LOOPBACK_HOSTS.has(u.hostname)) return { ok: true, uri: raw };
  return { ok: false, reason: "redirect_uri must use https, or http on localhost / 127.0.0.1 for apps on your computer." };
}

export function isLoopback(uri: string): boolean {
  try {
    const u = new URL(uri);
    return u.protocol === "http:" && LOOPBACK_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

/**
 * Does the redirect_uri in a request match one the client registered? Exact string comparison, with the one
 * exception RFC 8252 section 7.3 makes for loopback redirects: the port may differ (native apps pick a free port per
 * session). That exception is applied to localhost as well, because Claude Code registers http://localhost/callback.
 * Scheme, host, path and query must still be identical.
 */
export function matchRedirectUri(requested: unknown, registered: readonly string[]): boolean {
  if (typeof requested !== "string" || !requested) return false;
  if (registered.includes(requested)) return true;
  if (!isLoopback(requested)) return false;
  let r: URL;
  try {
    r = new URL(requested);
  } catch {
    return false;
  }
  if (r.hash || r.username || r.password) return false;
  return registered.some((reg) => {
    if (!isLoopback(reg)) return false;
    const g = new URL(reg);
    return g.protocol === r.protocol && g.hostname === r.hostname && g.pathname === r.pathname && g.search === r.search;
  });
}

/** The redirect URI with the authorization response added (code or error, state, iss per RFC 9207). */
export function withParams(redirectUri: string, params: Record<string, string | null | undefined>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined) u.searchParams.set(k, v);
  return u.toString();
}

/* ------------------------------------------------------------------ resource indicators (RFC 8707) */

/** The one protected resource here: the MCP endpoint on this origin, e.g. https://dryruncyber.com/mcp. */
export const mcpResource = (origin: string) => `${origin}/mcp`;

/**
 * The canonical form of a resource indicator, or null if it isn't one. Scheme and host are compared
 * case-insensitively; a single trailing slash is ignored; fragments are not allowed.
 */
export function canonicalResource(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw || raw.length > 512 || raw.includes("#")) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password || u.search) return null;
  const path = u.pathname.length > 1 ? u.pathname.replace(/\/$/, "") : "";
  return `${u.protocol}//${u.host}${path}`;
}

/** Is this requested resource the MCP server on this origin? Absent means "the only resource there is". */
export function resourceMatches(requested: unknown, origin: string): boolean {
  if (requested === undefined || requested === null || requested === "") return true;
  return canonicalResource(requested) === canonicalResource(mcpResource(origin));
}

/* ------------------------------------------------------------------ scopes */

/** Assistants get read-only access. Anything else asked for is ignored; the granted scope is always reported. */
export const OAUTH_SCOPES = ["read"] as const;
export function grantedScopes(_requested: unknown): string[] {
  return ["read"];
}
/** For a refresh: the client may ask for less, never more. Null if it asks for something it wasn't granted. */
export function narrowScopes(requested: unknown, granted: readonly string[]): string[] | null {
  if (requested === undefined || requested === null || requested === "") return [...granted];
  if (typeof requested !== "string") return null;
  const want = requested.split(/\s+/).filter(Boolean).filter((s) => s !== "offline_access");
  return want.every((s) => granted.includes(s)) ? (want.length ? want : [...granted]) : null;
}

/* ------------------------------------------------------------------ client metadata */

// eslint-disable-next-line no-control-regex -- stripping control and bidi characters is the point
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
/** A client-supplied display string: one line, no hidden characters, capped. */
export function cleanName(value: unknown, max = 80): string {
  const s = String(value ?? "").replace(INVISIBLE, " ").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export type AuthMethod = "none" | "client_secret_post" | "client_secret_basic";
export const AUTH_METHODS: readonly AuthMethod[] = ["none", "client_secret_post", "client_secret_basic"];

export type ClientMetadata = {
  redirect_uris: string[];
  client_name: string;
  client_uri: string | null;
  token_endpoint_auth_method: AuthMethod;
  grant_types: string[];
};
export type MetadataCheck = { ok: true; value: ClientMetadata } | { ok: false; error: "invalid_redirect_uri" | "invalid_client_metadata"; reason: string };

const GRANTS = new Set(["authorization_code", "refresh_token"]);
const MAX_REDIRECTS = 10;

function httpsUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 512) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Shared checks for a DCR request body and a Client ID Metadata Document. */
export function checkClientMetadata(body: unknown, opts: { defaultAuth: AuthMethod; allowSecret: boolean }): MetadataCheck {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "invalid_client_metadata", reason: "Send the client metadata as a JSON object." };
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.redirect_uris) || !b.redirect_uris.length) return { ok: false, error: "invalid_redirect_uri", reason: "redirect_uris is required: at least one https (or loopback) URL." };
  if (b.redirect_uris.length > MAX_REDIRECTS) return { ok: false, error: "invalid_redirect_uri", reason: `At most ${MAX_REDIRECTS} redirect_uris.` };
  const uris: string[] = [];
  for (const r of b.redirect_uris) {
    const c = checkRedirectUri(r);
    if (!c.ok) return { ok: false, error: "invalid_redirect_uri", reason: c.reason };
    if (!uris.includes(c.uri)) uris.push(c.uri);
  }
  const method = (b.token_endpoint_auth_method ?? opts.defaultAuth) as AuthMethod;
  if (!AUTH_METHODS.includes(method) || (!opts.allowSecret && method !== "none"))
    return { ok: false, error: "invalid_client_metadata", reason: `token_endpoint_auth_method must be ${opts.allowSecret ? "none, client_secret_post or client_secret_basic" : "none"}.` };
  const grants = b.grant_types === undefined ? ["authorization_code"] : b.grant_types;
  if (!Array.isArray(grants) || !grants.length || !grants.every((g) => typeof g === "string" && GRANTS.has(g)) || !grants.includes("authorization_code"))
    return { ok: false, error: "invalid_client_metadata", reason: "grant_types may be authorization_code and refresh_token only." };
  if (b.response_types !== undefined && !(Array.isArray(b.response_types) && b.response_types.every((t) => t === "code")))
    return { ok: false, error: "invalid_client_metadata", reason: 'response_types may only be ["code"].' };
  const name = cleanName(b.client_name);
  return {
    ok: true,
    value: {
      redirect_uris: uris,
      client_name: name || "Unnamed assistant",
      client_uri: httpsUrl(b.client_uri),
      token_endpoint_auth_method: method,
      grant_types: [...new Set(grants as string[])],
    },
  };
}

/** A DCR request (RFC 7591). The RFC's default authentication is client_secret_basic. */
export const checkRegistration = (body: unknown) => checkClientMetadata(body, { defaultAuth: "client_secret_basic", allowSecret: true });

/* ------------------------------------------------------------------ Client ID Metadata Documents */

/**
 * Is this client_id a Client ID Metadata Document URL we may fetch? https, a path, no fragment, query or
 * credentials, the default port, a public hostname (not an IP literal, not localhost or an internal name).
 * DNS answers are checked separately, at fetch time.
 */
export function isCimdUrl(raw: unknown, opts: { allowLocalHttp?: boolean } = {}): raw is string {
  if (typeof raw !== "string" || raw.length > 512) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (opts.allowLocalHttp && /^http:\/\/127\.0\.0\.1:\d{2,5}\/[A-Za-z0-9/_.-]+$/.test(raw)) return true;
  if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash || raw.includes("#")) return false;
  if (u.pathname === "/" || !u.pathname) return false;
  if (u.port && u.port !== "443") return false;
  const host = u.hostname.toLowerCase();
  if (!host.includes(".") || /^[\d.]+$/.test(host) || host.startsWith("[") || isPrivateAddress(host)) return false;
  if (host === "localhost" || /\.(localhost|local|internal|intranet|lan|home\.arpa|corp|private|test|invalid|onion)$/.test(host)) return false;
  return true;
}

/** Validate a fetched Client ID Metadata Document: its client_id must be the URL it came from, exactly. */
export function checkCimdDocument(url: string, doc: unknown): MetadataCheck {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return { ok: false, error: "invalid_client_metadata", reason: "The client metadata document isn't a JSON object." };
  const d = doc as Record<string, unknown>;
  if (d.client_id !== url) return { ok: false, error: "invalid_client_metadata", reason: "The document's client_id doesn't match its URL." };
  if (typeof d.client_name !== "string" || !d.client_name.trim()) return { ok: false, error: "invalid_client_metadata", reason: "The document has no client_name." };
  if ("client_secret" in d || "client_secret_expires_at" in d) return { ok: false, error: "invalid_client_metadata", reason: "A metadata document can't carry a client secret." };
  return checkClientMetadata(d, { defaultAuth: "none", allowSecret: false });
}

/** How long to keep a fetched document, from its Cache-Control, within our bounds. */
export function cimdCacheMs(cacheControl: string | null): number {
  const m = /max-age=(\d{1,9})/i.exec(cacheControl ?? "");
  if (/no-store|no-cache/i.test(cacheControl ?? "")) return TTL.cimdMin;
  const ms = m ? Number(m[1]) * 1000 : TTL.cimdDefault;
  return Math.min(TTL.cimdMax, Math.max(TTL.cimdMin, ms));
}

/* ------------------------------------------------------------------ client authentication at the token endpoint */

/** client_id and client_secret from HTTP Basic (RFC 6749 2.3.1: form-urlencoded inside), if present. */
export function basicCredentials(header: string | null | undefined): { id: string; secret: string } | null {
  const m = /^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(header ?? "");
  if (!m) return null;
  let raw: string;
  try {
    raw = atob(m[1]);
  } catch {
    return null;
  }
  const i = raw.indexOf(":");
  if (i < 0) return null;
  try {
    return { id: decodeURIComponent(raw.slice(0, i).replace(/\+/g, " ")), secret: decodeURIComponent(raw.slice(i + 1).replace(/\+/g, " ")) };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ metadata documents */

/** RFC 9728 Protected Resource Metadata for /mcp. */
export function protectedResourceMetadata(origin: string) {
  return {
    resource: mcpResource(origin),
    authorization_servers: [origin],
    scopes_supported: [...OAUTH_SCOPES],
    bearer_methods_supported: ["header"],
    resource_name: "Dry Run Cyber MCP",
    resource_documentation: `${origin}/developers#mcp`,
  };
}

/** RFC 8414 Authorization Server Metadata. The issuer is the origin, with no path. */
export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    scopes_supported: [...OAUTH_SCOPES],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: [...AUTH_METHODS],
    revocation_endpoint_auth_methods_supported: [...AUTH_METHODS],
    code_challenge_methods_supported: ["S256"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${origin}/developers#mcp`,
  };
}

/** The 401 challenge on /mcp (RFC 6750 + RFC 9728 5.1). */
export function bearerChallenge(origin: string, extra: { error?: string; description?: string; scope?: string } = {}): string {
  const q = (s: string) => s.replace(/["\\]/g, "");
  const parts = [`Bearer realm="Dry Run Cyber MCP"`, `resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`, `scope="${extra.scope ?? OAUTH_SCOPES.join(" ")}"`];
  if (extra.error) parts.push(`error="${q(extra.error)}"`);
  if (extra.description) parts.push(`error_description="${q(extra.description)}"`);
  return parts.join(", ");
}
