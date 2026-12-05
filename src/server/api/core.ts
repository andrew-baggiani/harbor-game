// The public API's building blocks with no database or runtime bindings, so they can be unit tested with plain Node
// (src/server/api/core.test.ts): key format and hashing, webhook signing, scope checks, webhook URL checks (no SSRF),
// cursors and retry timing. Everything here runs the same in a Worker and in Node 22 (Web Crypto, URL).

/* ------------------------------------------------------------------ API keys */

/** Every key starts with this, so it is easy to spot in code, logs and secret scanners. */
export const KEY_PREFIX = "drc_live_";
const KEY_BODY = 40;
const KEY_RE = /^drc_live_[A-Za-z0-9]{40}$/;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** Random characters from ALPHABET, without modulo bias (bytes 248..255 are thrown away). */
function randomChars(n: number): string {
  let out = "";
  while (out.length < n) {
    for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) {
      if (b >= 248) continue;
      out += ALPHABET[b % 62];
      if (out.length === n) break;
    }
  }
  return out;
}

/** A new key (about 238 bits of randomness). The raw key is shown once and never stored. */
export function generateApiKey(): { key: string; last4: string } {
  const key = KEY_PREFIX + randomChars(KEY_BODY);
  return { key, last4: key.slice(-4) };
}

export function isWellFormedKey(value: string): boolean {
  return KEY_RE.test(value);
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return toHex(new Uint8Array(digest));
}

/** What the database keeps instead of the key. Keys are long and random, so a plain SHA-256 is enough. */
export const hashApiKey = (key: string) => sha256Hex(key);

/** How a key is shown after creation: the prefix and the last four characters. */
export const maskKey = (last4: string) => `${KEY_PREFIX}…${last4}`;

/** The key from `Authorization: Bearer <key>`, or null. Only the header is ever read. */
export function bearerToken(header: string | null | undefined): string | null {
  if (!header) return null;
  const m = /^Bearer[ ]+(\S+)\s*$/i.exec(header);
  return m ? m[1] : null;
}

/** Query parameters that look like someone put a key in the URL (which ends up in logs and browser history). */
const KEYISH_PARAMS = new Set(["api_key", "apikey", "key", "token", "access_token", "auth", "authorization", "bearer"]);
export function keyInQuery(url: URL): boolean {
  for (const [k, v] of url.searchParams) {
    if (KEYISH_PARAMS.has(k.toLowerCase()) || v.includes(KEY_PREFIX)) return true;
  }
  return false;
}

/** Constant-time string comparison (length is not secret here: both sides are fixed-length hex). */
export function timingSafeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/* ------------------------------------------------------------------ scopes */

/**
 * Scopes a key can hold. Keys are read-only for now; the write scopes are reserved so later work (PSA sync writing
 * back, webhook management over the API) can add them without changing how keys are stored or checked.
 */
export const SCOPES = ["read", "webhooks:write", "write"] as const;
export type Scope = (typeof SCOPES)[number];
export const ISSUABLE_SCOPES: readonly Scope[] = ["read"];

/** A key may do something only if it holds that exact scope ("write" also covers "webhooks:write"). */
export function hasScope(held: readonly string[], need: Scope): boolean {
  if (held.includes(need)) return true;
  if (need === "webhooks:write" && held.includes("write")) return true;
  return false;
}

export function parseScopes(raw: string | null | undefined): Scope[] {
  try {
    const v = JSON.parse(raw ?? "[]") as unknown;
    return Array.isArray(v) ? (v.filter((s) => (SCOPES as readonly string[]).includes(s)) as Scope[]) : [];
  } catch {
    return [];
  }
}

/** Who a key belongs to: an MSP (all its client orgs) or one direct-customer org. */
export type Principal = { kind: "partner" | "org"; id: string };

/** The tenant check every client route runs: does this key's owner own this org? */
export function principalOwnsOrg(p: Principal, org: { id: string; partner_id: string | null } | null): boolean {
  if (!org) return false;
  if (p.kind === "org") return org.id === p.id;
  return org.partner_id !== null && org.partner_id === p.id;
}

/* ------------------------------------------------------------------ webhook signing */

export const SECRET_PREFIX = "whsec_";
export function generateWebhookSecret(): string {
  return SECRET_PREFIX + randomChars(40);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message))));
}

/** `X-DRC-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">` */
export async function signatureHeader(secret: string, body: string, timestamp: number): Promise<string> {
  return `t=${timestamp},v1=${await hmacHex(secret, `${timestamp}.${body}`)}`;
}

/**
 * What a receiver does: recompute the HMAC over the raw body, compare in constant time, and refuse old timestamps
 * (replays). Several v1 values are allowed, for secret rotation later.
 */
export async function verifySignature(
  header: string | null | undefined,
  body: string,
  secret: string,
  opts: { toleranceSeconds?: number; now?: number } = {},
): Promise<boolean> {
  if (!header) return false;
  let t: number | null = null;
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === "t" && v && /^\d{1,12}$/.test(v)) t = Number(v);
    else if (k === "v1" && v && /^[0-9a-f]{64}$/.test(v)) sigs.push(v);
  }
  if (t === null || !sigs.length) return false;
  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  if (Math.abs(now - t) > (opts.toleranceSeconds ?? 300)) return false;
  const expected = await hmacHex(secret, `${t}.${body}`);
  let ok = false;
  for (const s of sigs) ok = timingSafeEqual(expected, s) || ok;
  return ok;
}

/* ------------------------------------------------------------------ webhook URLs (no SSRF) */

function ipv4Parts(host: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

/** Loopback, private, link-local (cloud metadata), CGNAT, benchmark, multicast and reserved IPv4 ranges. */
export function isPrivateIpv4(host: string): boolean {
  const p = ipv4Parts(host);
  if (!p) return false;
  const [a, b, c] = p;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

/** Expands an IPv6 literal (without brackets) to eight 16-bit groups, or null if it isn't one. */
function ipv6Groups(host: string): number[] | null {
  let h = host.toLowerCase();
  if (!h.includes(":")) return null;
  const pct = h.indexOf("%");
  if (pct >= 0) h = h.slice(0, pct);
  // An embedded IPv4 tail (::ffff:10.0.0.1) becomes two groups.
  const v4 = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(h);
  if (v4) {
    const p = ipv4Parts(v4[1]);
    if (!p) return null;
    h = h.slice(0, -v4[1].length) + ((p[0] << 8) | p[1]).toString(16) + ":" + ((p[2] << 8) | p[3]).toString(16);
  }
  const halves = h.split("::");
  if (halves.length > 2) return null;
  const parse = (s: string) => (s ? s.split(":").map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN)) : []);
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  if ([...head, ...tail].some(Number.isNaN)) return null;
  const fill = 8 - head.length - tail.length;
  if (halves.length === 1 ? fill !== 0 : fill < 1) return null;
  return [...head, ...Array(halves.length === 2 ? fill : 0).fill(0), ...tail];
}

export function isPrivateIpv6(host: string): boolean {
  const g = ipv6Groups(host.replace(/^\[|\]$/g, ""));
  if (!g) return false;
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 old site local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  // IPv4-mapped (::ffff:a.b.c.d), IPv4-compatible (::a.b.c.d) and NAT64 (64:ff9b::a.b.c.d): judge the IPv4 inside.
  const mapped = g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0);
  const nat64 = g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0);
  if (mapped || nat64) {
    const v4 = `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
    return isPrivateIpv4(v4) || (mapped && g[5] === 0);
  }
  return false;
}

export function isPrivateAddress(host: string): boolean {
  return isPrivateIpv4(host) || isPrivateIpv6(host);
}

const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".intranet", ".lan", ".home.arpa", ".corp", ".private", ".test", ".invalid", ".onion"];
const OWN_HOSTS = ["dryruncyber.com", "workers.dev"];
const ALLOWED_PORTS = new Set(["", "443", "8443"]);

export type UrlCheck = { ok: true; url: string } | { ok: false; reason: string };

/**
 * Where a webhook may point: a public https host on the standard port, with no credentials in it. Private, loopback,
 * link-local (cloud metadata) and reserved addresses are refused here and again at send time; the host's DNS answers
 * are checked separately (webhooks.ts) because a public name can point at a private address.
 */
export function validateWebhookUrl(raw: string, opts: { allowExampleHosts?: boolean } = {}): UrlCheck {
  const input = (raw ?? "").trim();
  if (!input) return { ok: false, reason: "Enter the URL that should receive events." };
  if (input.length > 2048) return { ok: false, reason: "That URL is too long." };
  let u: URL;
  try {
    u = new URL(input);
  } catch {
    return { ok: false, reason: "That isn't a valid URL." };
  }
  if (u.protocol !== "https:") return { ok: false, reason: "Webhook URLs must use https." };
  if (u.username || u.password) return { ok: false, reason: "Leave credentials out of the URL; verify the signature instead." };
  if (!ALLOWED_PORTS.has(u.port)) return { ok: false, reason: "Use the standard https port (443 or 8443)." };
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  const bare = host.replace(/^\[|\]$/g, "");
  if (isPrivateAddress(bare)) return { ok: false, reason: "That address is private, loopback or reserved." };
  if (ipv4Parts(bare) || bare.includes(":")) return { ok: false, reason: "Use a hostname, not an IP address." };
  if (!host.includes(".")) return { ok: false, reason: "Use a full public hostname." };
  if (host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) return { ok: false, reason: "That hostname isn't public." };
  if (!opts.allowExampleHosts && (host === "example.com" || host.endsWith(".example") || host.endsWith(".example.com")))
    return { ok: false, reason: "Use your real endpoint, not an example domain." };
  if (OWN_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return { ok: false, reason: "Webhooks can't point back at Dry Run Cyber." };
  if (host === "metadata.google.internal" || host === "metadata") return { ok: false, reason: "That hostname isn't public." };
  u.hash = "";
  return { ok: true, url: u.toString() };
}

/* ------------------------------------------------------------------ pagination, retries, events */

export const PAGE_DEFAULT = 50;
export const PAGE_MAX = 100;

export function parseLimit(raw: string | null): number | null {
  if (raw === null || raw === "") return PAGE_DEFAULT;
  if (!/^\d{1,4}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 && n <= PAGE_MAX ? n : null;
}

/** Cursors are opaque to callers: the last id on the page, base64url encoded. */
export function encodeCursor(lastId: string): string {
  return btoa(lastId).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function decodeCursor(cursor: string | null): string | null | false {
  if (cursor === null || cursor === "") return null;
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(cursor)) return false;
  try {
    const id = atob(cursor.replace(/-/g, "+").replace(/_/g, "/"));
    return /^[A-Za-z0-9_]{1,80}$/.test(id) ? id : false;
  } catch {
    return false;
  }
}

/** Sorted by id, a page after `after`, and whether there is more. */
export function page<T extends { id: string }>(rows: T[], after: string | null, limit: number) {
  const sorted = [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const rest = after ? sorted.filter((r) => r.id > after) : sorted;
  const data = rest.slice(0, limit);
  const hasMore = rest.length > limit;
  return { data, hasMore, nextCursor: hasMore && data.length ? encodeCursor(data[data.length - 1].id) : null };
}

/** Minutes to wait after the nth failed attempt; after the last one the delivery is marked failed (about 2 days). */
export const RETRY_MINUTES = [1, 5, 30, 120, 360, 720, 1440] as const;
export const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;
export function nextRetryDelayMs(attempts: number): number | null {
  const m = RETRY_MINUTES[attempts - 1];
  return m === undefined ? null : m * 60_000;
}

export const EVENT_TYPES = [
  "learner.enrolled",
  "learner.removed",
  "learner.shift_completed",
  "client.overdue",
  "client.completed",
  "evidence.ready",
] as const;
export type EventType = (typeof EVENT_TYPES)[number] | "webhook.test";

export const RATE_LIMIT = { requests: 120, windowSeconds: 60 } as const;

/** The fixed window a request falls in, and when it resets (unix seconds). */
export function rateWindow(nowMs: number, windowSeconds: number = RATE_LIMIT.windowSeconds) {
  const window = Math.floor(nowMs / 1000 / windowSeconds);
  return { window, resetAt: (window + 1) * windowSeconds };
}
