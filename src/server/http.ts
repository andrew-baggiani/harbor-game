export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });

export const bad = (message: string, status = 400) => json({ error: message }, status);

export async function readJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

/** True when the request is served from this machine (wrangler dev), never in production. */
export function isLocal(request: Request): boolean {
  const host = new URL(request.url).hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

/** Only same-site relative paths are allowed as post-login destinations (see src/lib/safe-next.ts). */
export { safeNext } from "@/lib/safe-next";

/** Response headers with several Set-Cookie values. */
export function cookieHeaders(base: Record<string, string>, cookies: string[]): Headers {
  const h = new Headers(base);
  for (const c of cookies) h.append("set-cookie", c);
  return h;
}
