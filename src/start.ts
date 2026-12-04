import { createMiddleware, createStart } from "@tanstack/react-start";
import { auditApiAction } from "@/server/audit";

/**
 * Security headers on every response the Worker renders (pages and API). Static files get theirs from
 * public/_headers. No script-source policy yet: these directives only lock down framing, plugins, base
 * URLs and where forms may post, so nothing on the site can break.
 */
const HEADERS: Record<string, string> = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), usb=(), payment=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Content-Security-Policy":
    "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self' https://checkout.stripe.com https://billing.stripe.com",
};

const securityHeaders = createMiddleware({ type: "request" }).server(async ({ next }) => {
  const result = await next();
  let response = result.response;
  try {
    for (const [k, v] of Object.entries(HEADERS))
      if (!response.headers.has(k)) response.headers.set(k, v);
  } catch {
    // Immutable headers (a proxied response): copy it so they can be added.
    response = new Response(response.body, response);
    for (const [k, v] of Object.entries(HEADERS))
      if (!response.headers.has(k)) response.headers.set(k, v);
  }
  return { ...result, response };
});

const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);
/** Posted to by Stripe's servers, which send no browser origin; its signature is checked instead. */
const NO_ORIGIN_CHECK = new Set(["/api/stripe/webhook"]);

/**
 * Cross-site request guard for the API: a page on another site can't make a signed-in browser change anything
 * here. The session cookie is already SameSite=Lax; this is the server-side check behind it. Requests with no
 * browser origin at all (scripts, servers) carry no session cookie, so they get nothing they couldn't already.
 */
function crossSite(request: Request): boolean {
  const url = new URL(request.url);
  if (
    !url.pathname.startsWith("/api/") ||
    !UNSAFE.has(request.method) ||
    NO_ORIGIN_CHECK.has(url.pathname)
  )
    return false;
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return true;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host !== url.host;
  } catch {
    return true;
  }
}

const apiGuard = createMiddleware({ type: "request" }).server(async ({ request, next }) => {
  if (crossSite(request)) {
    return new Response(JSON.stringify({ error: "Cross-site requests aren't allowed." }), {
      status: 403,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    }) as never;
  }
  const isPost = request.method === "POST" && new URL(request.url).pathname.startsWith("/api/");
  // Read the body for the audit log from a copy, before the handler consumes the original.
  const body = isPost ? request.clone().json() : null;
  const result = await next();
  if (body) await auditApiAction(request, body, result.response);
  return result;
});

export const startInstance = createStart(() => ({
  requestMiddleware: [securityHeaders, apiGuard],
}));
