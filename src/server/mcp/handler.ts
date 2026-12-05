// The remote MCP server at https://dryruncyber.com/mcp (Streamable HTTP, JSON responses, no sessions).
// Authentication, scopes, rate limits and tenancy are the public API's (src/server/api/*): a drc_live_ key in
// `Authorization: Bearer`, the "read" scope, 120 requests a minute per key (shared with /api/v1), and the key
// owner's clients only. No cookies are read, keys in the URL are refused, and browsers from other sites are turned
// away (Origin check, no CORS). Every tools/call is written to the audit log (tool name and client, no arguments).
import { getDb, getEnv } from "@/server/env";
import { newId } from "@/server/crypto";
import { audit } from "@/server/audit";
import { authenticateKey, rateLimit } from "@/server/api/store";
import { bearerToken, hasScope, keyInQuery } from "@/server/api/core";
import { lazyTick } from "@/server/api/events";
import { ERR, handleMessage, type RpcResponse } from "@/server/mcp/protocol";
import { TOOLS, runTool } from "@/server/mcp/tools";
import { mcpData } from "@/server/mcp/data";

const MAX_BODY = 64 * 1024;
const REALM = 'Bearer realm="Dry Run Cyber MCP"';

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
    const token = bearerToken(request.headers.get("authorization"));
    if (!token) return reply(401, rpcError(ERR.INVALID_REQUEST, "Send your Dry Run Cyber API key as Authorization: Bearer drc_live_..."), { ...base, "www-authenticate": REALM });
    const key = await authenticateKey(db, token);
    if (!key) return reply(401, rpcError(ERR.INVALID_REQUEST, "That API key isn't valid or has been revoked."), { ...base, "www-authenticate": `${REALM}, error="invalid_token"` });
    if (!hasScope(key.scopes, "read")) return reply(403, rpcError(ERR.INVALID_REQUEST, 'This key doesn\'t have the "read" scope.'), { ...base, "www-authenticate": `${REALM}, error="insufficient_scope", scope="read"` });
    const rl = await rateLimit(db, key.id);
    Object.assign(base, { "x-ratelimit-limit": String(rl.limit), "x-ratelimit-remaining": String(rl.remaining), "x-ratelimit-reset": String(rl.resetAt) });
    if (!rl.allowed)
      return reply(429, rpcError(ERR.INVALID_REQUEST, `Rate limit is ${rl.limit} requests a minute per key (shared with the REST API). Try again after the reset.`), {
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
        userId: null,
        email: null,
        area: "mcp",
        action: `tools/call ${out.tool}`,
        target: `key=${key.id} ${key.owner.kind}=${key.owner.id}${client ? ` client=${client}` : ""}${(out.body?.result as { isError?: boolean } | undefined)?.isError ? " error" : ""}`,
        status: out.status,
      });
    return reply(out.status, out.body, base);
  } catch (err) {
    console.error("[mcp]", requestId, err instanceof Error ? err.message : "error");
    return reply(500, rpcError(ERR.INTERNAL, `Something went wrong on our side. Quote request id ${requestId} if you contact us.`), base);
  }
}
