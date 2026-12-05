// Where a sign-in may send someone afterwards: only a path on this same site. Shared by the server (magic links,
// OAuth) and the login page, so both apply the same rule.

const BASE = "https://x.invalid";

/**
 * Returns `next` as a same-origin path (path, query and hash only), or `fallback` when it could leave the site.
 * Control characters (a tab or newline the browser would strip), backslashes and anything that parses to another
 * origin (`//host`, `/\host`, `https:...`, encoded variants) are refused.
 */
export function safeNext(next: string | null | undefined, fallback = "/portal"): string {
  if (typeof next !== "string" || !next || next.length > 2048) return fallback;
  // C0 controls, DEL and C1 controls: browsers drop tabs and newlines inside URLs, which turns "/\t/evil" into "//evil".
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f]/.test(next)) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  // Encoded slashes, backslashes or controls right after the first slash can be decoded later by a router.
  let decoded = next;
  try {
    decoded = decodeURIComponent(next);
  } catch {
    return fallback;
  }
  // eslint-disable-next-line no-control-regex
  if (decoded.startsWith("//") || decoded.includes("\\") || /[\u0000-\u001f\u007f-\u009f]/.test(decoded)) return fallback;
  let url: URL;
  try {
    url = new URL(next, BASE);
  } catch {
    return fallback;
  }
  if (url.origin !== BASE) return fallback;
  const out = `${url.pathname}${url.search}${url.hash}`;
  return out.startsWith("/") && !out.startsWith("//") ? out : fallback;
}
