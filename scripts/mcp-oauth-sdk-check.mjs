// Optional extra check: the official MCP TypeScript SDK client (v1) runs the whole OAuth flow headless against a local
// /mcp seeded by scripts/mcp-oauth-e2e.mjs: 401 → resource metadata → AS metadata → Dynamic Client Registration →
// authorize (PKCE, resource) → our consent (approved over HTTP with a signed-in admin's session) → token → tools.
// The SDK isn't a dependency of this app, so run it from a scratch directory:
//
//   mkdir -p /tmp/mcp-sdk && cd /tmp/mcp-sdk && npm init -y && npm i @modelcontextprotocol/sdk@1
//   cp <repo>/scripts/mcp-oauth-sdk-check.mjs . && node mcp-oauth-sdk-check.mjs http://127.0.0.1:8899
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";

const BASE = process.argv[2] ?? "http://127.0.0.1:8899";
const REDIRECT = "http://127.0.0.1:53999/callback";
let bad = 0;
const ok = (n, c, d = "") => {
  console.log(`${c ? "ok  " : "FAIL"} ${n}${c ? "" : " -> " + d}`);
  if (!c) bad++;
};

// A signed-in MSP admin (local devLink sign-in), who approves on the consent screen.
const r = await fetch(`${BASE}/api/auth/request`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "admin@copperline-qa.example" }) });
const { devLink } = await r.json();
const cookie = (await fetch(devLink, { redirect: "manual" })).headers.get("set-cookie").split(";")[0];

let code = null;
let iss = null;
const store = {};
const provider = {
  get redirectUrl() {
    return REDIRECT;
  },
  get clientMetadata() {
    return { client_name: "MCP SDK check", redirect_uris: [REDIRECT], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
  },
  state: () => "sdk-state",
  clientInformation: () => store.client,
  saveClientInformation: (c) => (store.client = c),
  tokens: () => store.tokens,
  saveTokens: (t) => (store.tokens = t),
  saveCodeVerifier: (v) => (store.verifier = v),
  codeVerifier: () => store.verifier,
  async redirectToAuthorization(url) {
    store.authUrl = url;
    // The browser part, done over HTTP: authorize → /connect?request= → approve.
    const a = await fetch(url, { redirect: "manual" });
    const request = new URL(a.headers.get("location"), BASE).searchParams.get("request");
    const info = await (await fetch(`${BASE}/api/oauth/consent?request=${request}`, { headers: { cookie } })).json();
    const d = await (
      await fetch(`${BASE}/api/oauth/consent`, { method: "POST", headers: { cookie, "content-type": "application/json", origin: BASE }, body: JSON.stringify({ request, decision: "approve", workspace: info.workspaces[0].id }) })
    ).json();
    const back = new URL(d.redirect);
    code = back.searchParams.get("code");
    iss = back.searchParams.get("iss");
    ok("SDK: redirected back with code, state and iss", !!code && back.searchParams.get("state") === "sdk-state" && iss === BASE, d.redirect);
  },
};

const url = new URL(`${BASE}/mcp`);
let transport = new StreamableHTTPClientTransport(url, { authProvider: provider });
try {
  await new Client({ name: "sdk-oauth-check", version: "1.0.0" }).connect(transport);
  ok("SDK: first connect should require authorization", false);
} catch (err) {
  ok("SDK: first connect -> UnauthorizedError, after discovery and registration", err instanceof UnauthorizedError && /^drc_client_/.test(store.client?.client_id ?? ""), String(err));
}
const au = store.authUrl;
ok("SDK: authorize URL has PKCE S256 and the resource", au?.searchParams.get("code_challenge_method") === "S256" && au.searchParams.get("resource") === `${BASE}/mcp`, au?.toString());
await transport.finishAuth(code);
ok("SDK: finishAuth exchanged the code for access + refresh tokens", /^drc_at_/.test(store.tokens?.access_token ?? "") && /^drc_rt_/.test(store.tokens?.refresh_token ?? ""));
transport = new StreamableHTTPClientTransport(url, { authProvider: provider });
const client = new Client({ name: "sdk-oauth-check", version: "1.0.0" });
await client.connect(transport);
const { tools } = await client.listTools();
ok(`SDK: listTools with the OAuth token -> ${tools.length} read-only tools`, tools.length === 8 && tools.every((t) => t.annotations?.readOnlyHint));
const res = await client.callTool({ name: "list_clients", arguments: {} });
ok("SDK: callTool list_clients", !res.isError && res.structuredContent?.clients?.length >= 1, JSON.stringify(res).slice(0, 200));
await client.close();
// An expired access token: the SDK refreshes with the rotated refresh token on 401.
store.tokens = { ...store.tokens, access_token: "drc_at_" + "x".repeat(43) };
const t2 = new StreamableHTTPClientTransport(url, { authProvider: provider });
const c2 = new Client({ name: "sdk-oauth-check", version: "1.0.0" });
try {
  await c2.connect(t2);
  ok("SDK: on 401 it refreshed and carried on", (await c2.listTools()).tools.length === 8 && store.tokens.access_token !== "drc_at_" + "x".repeat(43));
} catch (err) {
  ok("SDK: on 401 it refreshed and carried on", false, String(err));
}
process.exit(bad ? 1 : 0);
