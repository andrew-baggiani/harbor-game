// Optional extra check: the official MCP TypeScript SDK clients (v1 with the legacy initialize handshake, v2 with
// 2026-07-28 negotiation) against a local /mcp seeded by scripts/mcp-e2e.mjs. The SDK isn't a dependency of this
// app, so run it from a scratch directory:
//
//   KEYS=/tmp/mcp-keys.json node --experimental-strip-types scripts/mcp-e2e.mjs
//   mkdir -p /tmp/mcp-sdk && cd /tmp/mcp-sdk && npm init -y && npm i @modelcontextprotocol/sdk@1 @modelcontextprotocol/client@2
//   cp <repo>/scripts/mcp-sdk-check.mjs . && node mcp-sdk-check.mjs /tmp/mcp-keys.json http://127.0.0.1:8877/mcp
//
// The MCP Inspector's CLI works too:
//   npx @modelcontextprotocol/inspector@0.18.0 --cli http://127.0.0.1:8877/mcp --transport http \
//     --header "Authorization: Bearer $KEY" --method tools/list
import fs from "node:fs";
import { Client as V1Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport as V1Transport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Client as V2Client, StreamableHTTPClientTransport as V2Transport } from "@modelcontextprotocol/client";

const { keyA } = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const url = new URL(process.argv[3] ?? "http://127.0.0.1:8877/mcp");
const headers = { Authorization: `Bearer ${keyA}` };
let bad = 0;
const ok = (n, c, d = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${c ? "" : " -> " + d}`); if (!c) bad++; };

async function run(label, client, transport) {
  await client.connect(transport);
  ok(`${label}: connected, protocol ${client.getNegotiatedProtocolVersion?.() ?? "(n/a)"}`, true);
  const { tools } = await client.listTools();
  ok(`${label}: listTools -> ${tools.length} tools, all read-only`, tools.length === 8 && tools.every((t) => t.annotations?.readOnlyHint === true));
  const r = await client.callTool({ name: "overdue_report", arguments: {} });
  ok(`${label}: callTool overdue_report -> structuredContent`, !r.isError && r.structuredContent?.clients?.[0]?.name === "Kittredge Freight", JSON.stringify(r).slice(0, 300));
  const t = await client.callTool({ name: "training_risk", arguments: { client: "Kittredge Freight", topic: "mfa" } });
  ok(`${label}: callTool training_risk`, !t.isError && t.structuredContent?.topics?.length >= 1);
  const e = await client.callTool({ name: "get_client", arguments: { client: "Harrow Dental" } });
  ok(`${label}: foreign client -> isError`, e.isError === true);
  await client.close();
}

await run("SDK v1 1.32.2 (legacy initialize)", new V1Client({ name: "sdk-check", version: "1.0.0" }), new V1Transport(url, { requestInit: { headers } }));
const v2 = new V2Client({ name: "sdk-check", version: "2.0.0" }, { versionNegotiation: { mode: "auto" } });
await run("SDK v2 2.4.0 (auto negotiation)", v2, new V2Transport(url, { requestInit: { headers } }));
const pinned = new V2Client({ name: "sdk-check", version: "2.0.0" }, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
await run("SDK v2 2.4.0 (pinned 2026-07-28)", pinned, new V2Transport(url, { requestInit: { headers } }));
process.exit(bad ? 1 : 0);
