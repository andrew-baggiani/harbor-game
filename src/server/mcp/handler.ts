// The remote MCP server at https://dryruncyber.com/mcp (Streamable HTTP, JSON responses, no sessions).
// Two credentials work, both in `Authorization: Bearer`: an API key (drc_live_, src/server/api/*) or an OAuth access
// token issued to an AI assistant (drc_at_, src/server/oauth/*), which is audience-bound to this resource. Either way:
// the "read" scope, 120 requests a minute per credential (an API key's limit is shared with /api/v1), and that
// owner's clients only. A 401 carries a WWW-Authenticate challenge pointing at the Protected Resource Metadata. No cookies are read, keys in the URL are refused, and browsers from other sites are turned
// away (Origin check, no CORS). Every tools/call is written to the audit log (tool name and client, no arguments).
import { getDb, getEnv } from "@/server/env";
import { newId } from "@/server/crypto";
import { audit } from "@/server/audit";
import { authenticateKey, rateLimit } from "@/server/api/store";
import { bearerToken, hasScope, isWellFormedKey, keyInQuery } from "@/server/api/core";
import { bearerChallenge, canonicalResource, isCredential, mcpResource } from "@/server/oauth/core";
import { authenticateAccessToken } from "@/server/oauth/store";
import { lazyTick } from "@/server/api/events";
import { ERR, handleMessage, type RpcResponse } from "@/server/mcp/protocol";
import { TOOLS, runTool } from "@/server/mcp/tools";
import { mcpData } from "@/server/mcp/data";

const MAX_BODY = 64 * 1024;

/**
 * The credential from the Authorization header: "Bearer <token>", or, for clients that put only the token in the
 * header (the xAI API's remote MCP `authorization` field is documented as "a token"), the bare value when it is
 * exactly a well-formed key or access token. Never from the URL.
 */
export function credentialFrom(header: string | null): string | null {
  const t = bearerToken(header);
  if (t) return t;
  const raw = (header ?? "").trim();
  return isWellFormedKey(raw) || isCredential("access", raw) ? raw : null;
}

function reply(status: number, body: RpcResponse | null, headers: Record<string, string>): Response {
  return new Response(body ? JSON.stringify(body) : null, {
    status,
    headers: { ...(body ? { "content-type": "application/json; charset=utf-8" } : {}), "cache-control": "no-store", ...headers },
  });
}
const rpcError = (code: number, message: string, data?: unknown): RpcResponse => ({ jsonrpc: "2.0", error: { code, message, ...(data === undefined ? {} : { data }) } });

/** A browser on another site (DNS rebinding or a stray page) gets nothing. Servers send no Origin at all. */
export function foreignOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host !== new URL(request.url).host;
  } catch {
    return true;
  }
}

async function readBody(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; status: number; error: RpcResponse }> {
  const len = Number(request.headers.get("content-length") ?? "0");
  if (len > MAX_BODY) return { ok: false, status: 413, error: rpcError(ERR.INVALID_REQUEST, "Request too large.") };
  const text = await request.text();
  if (text.length > MAX_BODY) return { ok: false, status: 413, error: rpcError(ERR.INVALID_REQUEST, "Request too large.") };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: true, value: undefined };
  }
}

export async function handleMcp(request: Request): Promise<Response> {
  const requestId = newId("req_");
  const base: Record<string, string> = { "x-request-id": requestId };
  try {
    const url = new URL(request.url);
    if (foreignOrigin(request)) return reply(403, rpcError(ERR.INVALID_REQUEST, "Cross-origin browser requests aren't allowed. Connect from an MCP client."), base);
    if (keyInQuery(url))
      return reply(400, rpcError(ERR.INVALID_REQUEST, "Send the API key in the Authorization header (Bearer), never in the URL. If a real key was in this URL, revoke it."), base);
    if (request.method !== "POST")
      // No standalone SSE stream (GET) and no sessions to end (DELETE); no CORS preflight (OPTIONS).
      return reply(405, rpcError(ERR.INVALID_REQUEST, "Method not allowed: send JSON-RPC messages with POST."), { ...base, allow: "POST" });
    const ctype = request.headers.get("content-type") ?? "";
    if (!/^application\/json\b/i.test(ctype)) return reply(415, rpcError(ERR.INVALID_REQUEST, "Content-Type must be application/json."), base);
    const accept = request.headers.get("accept");
    if (accept && !/application\/json|application\/\*|\*\/\*/i.test(accept)) return reply(406, rpcError(ERR.INVALID_REQUEST, "Accept must include application/json."), base);

    const db = await getDb();
    if (!db) return reply(503, rpcError(ERR.INTERNAL, "The database isn't connected here."), base);
    const token = credentialFrom(request.headers.get("authorization"));
    if (!token)
      return reply(401, rpcError(ERR.INVALID_REQUEST, "Sign in to Dry Run Cyber from your assistant (OAuth), or send an API key as Authorization: Bearer drc_live_..."), {
        ...base,
        "www-authenticate": bearerChallenge(url.origin),
      });
    const oauth = isCredential("access", token);
    // OAuth tokens are only accepted if they were issued for this resource (the audience), on this origin.
    const key = oauth ? await authenticateAccessToken(db, token, canonicalResource(mcpResource(url.origin))!) : await authenticateKey(db, token);
    if (!key)
      return reply(401, rpcError(ERR.INVALID_REQUEST, oauth ? "That sign-in has expired or was revoked. Reconnect from your assistant." : "That API key isn't valid or has been revoked."), {
        ...base,
        "www-authenticate": bearerChallenge(url.origin, { error: "invalid_token" }),
      });
    if (!hasScope(key.scopes, "read"))
      return reply(403, rpcError(ERR.INVALID_REQUEST, 'This credential doesn\'t have the "read" scope.'), { ...base, "www-authenticate": bearerChallenge(url.origin, { error: "insufficient_scope", scope: "read" }) });
    const rl = await rateLimit(db, key.id);
    Object.assign(base, { "x-ratelimit-limit": String(rl.limit), "x-ratelimit-remaining": String(rl.remaining), "x-ratelimit-reset": String(rl.resetAt) });
    if (!rl.allowed)
      return reply(429, rpcError(ERR.INVALID_REQUEST, `Rate limit is ${rl.limit} requests a minute per ${key.via ? "connection" : "key (shared with the REST API)"}. Try again after the reset.`), {
        ...base,
        "retry-after": String(Math.max(1, rl.resetAt - Math.floor(Date.now() / 1000))),
      });
    const env = await getEnv();
    // Webhook retries and the overdue scan also run off API traffic, as they do for /api/v1.
    await lazyTick(db, env);

    const body = await readBody(request);
    if (!body.ok) return reply(body.status, body.error, base);
    const data = mcpData(db, key, url.origin);
    let client: string | undefined;
    const out = await handleMessage(body.value, request.headers, TOOLS, async (name, args) => {
      const r = await runTool(data, name, args);
      if (typeof args.client === "string" && "data" in r) {
        const d = r.data as { client?: { id?: string }; scope?: { client?: { id?: string } } };
        client = d.client?.id ?? d.scope?.client?.id;
      }
      return r;
    });
    if (out.method === "tools/call" && out.tool)
      await audit(db, request, {
        userId: key.via?.userId ?? null,
        email: key.via?.email ?? null,
        area: "mcp",
        action: `tools/call ${out.tool}`,
        target: `${key.via ? `grant=${key.id} app=${key.via.clientName.replace(/\s+/g, "_").slice(0, 40)}` : `key=${key.id}`} ${key.owner.kind}=${key.owner.id}${client ? ` client=${client}` : ""}${(out.body?.result as { isError?: boolean } | undefined)?.isError ? " error" : ""}`,
        status: out.status,
      });
    return reply(out.status, out.body, base);
  } catch (err) {
    console.error("[mcp]", requestId, err instanceof Error ? err.message : "error");
    return reply(500, rpcError(ERR.INTERNAL, `Something went wrong on our side. Quote request id ${requestId} if you contact us.`), base);
  }
}
