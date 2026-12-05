import { test } from "node:test";
import assert from "node:assert/strict";
import { ERR, LEGACY_VERSIONS, decodeHeaderValue, handleMessage, validateArgs, type CallTool, type ToolDef } from "./protocol.ts";
import { TOOLS } from "./tools.ts";

const headers = (h: Record<string, string> = {}) => {
  const m = new Map(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (n: string) => m.get(n.toLowerCase()) ?? null };
};
const echo: CallTool = async (name, args) => ({ summary: `ran ${name}`, data: { args } });
const META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}, "io.modelcontextprotocol/clientInfo": { name: "t", version: "1" } };
const modernH = (method: string, name?: string) => headers({ "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": method, ...(name ? { "Mcp-Name": name } : {}) });
const result = (o: Awaited<ReturnType<typeof handleMessage>>) => o.body?.result as Record<string, unknown>;

/* ---------------- JSON-RPC framing */

test("parse error, batches and non-2.0 messages are refused with 400", async () => {
  assert.equal((await handleMessage(undefined, headers(), TOOLS, echo)).body?.error?.code, ERR.PARSE);
  const batch = await handleMessage([{ jsonrpc: "2.0", id: 1, method: "ping" }], headers(), TOOLS, echo);
  assert.equal(batch.status, 400);
  assert.equal(batch.body?.error?.code, ERR.INVALID_REQUEST);
  assert.equal((await handleMessage({ id: 1, method: "ping" }, headers(), TOOLS, echo)).body?.error?.code, ERR.INVALID_REQUEST);
  assert.equal((await handleMessage({ jsonrpc: "2.0", id: null, method: "ping" }, headers(), TOOLS, echo)).status, 400);
  assert.equal((await handleMessage({ jsonrpc: "2.0", id: 1, method: 7 }, headers(), TOOLS, echo)).status, 400);
  assert.equal((await handleMessage({ jsonrpc: "2.0", id: 1, method: "ping", params: [] }, headers(), TOOLS, echo)).status, 400);
});

test("notifications and client responses get 202 with no body", async () => {
  const n = await handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, headers(), TOOLS, echo);
  assert.deepEqual([n.status, n.body], [202, null]);
  const r = await handleMessage({ jsonrpc: "2.0", id: 9, result: {} }, headers(), TOOLS, echo);
  assert.equal(r.status, 202);
});

/* ---------------- legacy era (initialize handshake) */

test("initialize negotiates a legacy version and never mints a session", async () => {
  const init = (v: string) => handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: v, capabilities: {}, clientInfo: { name: "x", version: "1" } } }, headers(), TOOLS, echo);
  for (const v of LEGACY_VERSIONS) assert.equal(result(await init(v)).protocolVersion, v);
  const odd = result(await init("2024-11-05"));
  assert.equal(odd.protocolVersion, "2025-11-25");
  assert.deepEqual(odd.capabilities, { tools: { listChanged: false } });
  assert.equal((odd.serverInfo as { name: string }).name, "dryruncyber");
  assert.equal(typeof odd.instructions, "string");
  assert.equal((await handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }, headers(), TOOLS, echo)).body?.error?.code, ERR.INVALID_PARAMS);
});

test("legacy ping, tools/list and tools/call", async () => {
  const h = headers({ "MCP-Protocol-Version": "2025-06-18" });
  assert.deepEqual(result(await handleMessage({ jsonrpc: "2.0", id: "a", method: "ping" }, h, TOOLS, echo)), {});
  const list = result(await handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, h, TOOLS, echo));
  assert.equal((list.tools as ToolDef[]).length, 8);
  assert.equal(list.resultType, undefined, "legacy results don't carry resultType");
  const call = result(await handleMessage({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "usage", arguments: {} } }, h, TOOLS, echo));
  assert.equal(call.isError, false);
  assert.deepEqual(call.structuredContent, { args: {} });
  const content = call.content as { type: string; text: string }[];
  assert.equal(content[0].text, "ran usage");
  assert.deepEqual(JSON.parse(content[1].text), { args: {} });
});

test("legacy: no header means 2025-03-26; an unknown header version is 400", async () => {
  assert.equal((await handleMessage({ jsonrpc: "2.0", id: 1, method: "ping" }, headers(), TOOLS, echo)).status, 200);
  const bad = await handleMessage({ jsonrpc: "2.0", id: 1, method: "ping" }, headers({ "MCP-Protocol-Version": "1999-01-01" }), TOOLS, echo);
  assert.equal(bad.status, 400);
  assert.equal(bad.body?.error?.code, ERR.UNSUPPORTED_VERSION);
});

test("legacy unknown method is a JSON-RPC -32601", async () => {
  const o = await handleMessage({ jsonrpc: "2.0", id: 1, method: "resources/list" }, headers(), TOOLS, echo);
  assert.equal(o.body?.error?.code, ERR.METHOD_NOT_FOUND);
});

/* ---------------- modern era (2026-07-28) */

test("server/discover advertises versions, capabilities, identity and caching", async () => {
  const o = await handleMessage({ jsonrpc: "2.0", id: 1, method: "server/discover", params: { _meta: META } }, modernH("server/discover"), TOOLS, echo);
  const r = result(o);
  assert.equal(o.status, 200);
  assert.equal(r.resultType, "complete");
  assert.ok((r.supportedVersions as string[]).includes("2026-07-28") && (r.supportedVersions as string[]).includes("2025-11-25"));
  assert.deepEqual(r.capabilities, { tools: { listChanged: false } });
  assert.equal((r._meta as Record<string, { name: string }>)["io.modelcontextprotocol/serverInfo"].name, "dryruncyber");
  assert.equal(typeof r.ttlMs, "number");
  assert.equal(r.cacheScope, "private");
});

test("modern tools/list: deterministic, read-only annotations, cache hints", async () => {
  const r = result(await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } }, modernH("tools/list"), TOOLS, echo));
  const tools = r.tools as ToolDef[];
  assert.deepEqual(
    tools.map((t) => t.name),
    ["list_clients", "get_client", "list_people", "client_progress", "training_risk", "evidence_summary", "usage", "overdue_report"],
  );
  for (const t of tools) {
    assert.equal(t.annotations.readOnlyHint, true, t.name);
    assert.equal(t.annotations.openWorldHint, false, t.name);
    assert.equal(t.annotations.destructiveHint, false, t.name);
    assert.equal(t.inputSchema.type, "object");
    assert.equal(t.inputSchema.additionalProperties, false);
    assert.match(t.name, /^[a-z_]{1,64}$/);
  }
  assert.equal(r.resultType, "complete");
  assert.ok(typeof r.ttlMs === "number" && r.cacheScope === "private");
  // A cursor from nowhere is refused rather than ignored.
  assert.equal((await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META, cursor: "x" } }, modernH("tools/list"), TOOLS, echo)).status, 400);
});

test("modern tools/call needs matching Mcp-Method and Mcp-Name headers", async () => {
  const msg = { jsonrpc: "2.0", id: 5, method: "tools/call", params: { _meta: META, name: "usage", arguments: {} } };
  const okR = await handleMessage(msg, modernH("tools/call", "usage"), TOOLS, echo);
  assert.equal(okR.status, 200);
  assert.equal(result(okR).resultType, "complete");
  assert.equal(okR.tool, "usage");
  const b64 = `=?base64?${btoa("usage")}?=`;
  assert.equal((await handleMessage(msg, modernH("tools/call", b64), TOOLS, echo)).status, 200, "base64 sentinel is decoded");
  for (const h of [modernH("tools/call"), modernH("tools/call", "list_clients"), modernH("tools/list", "usage"), headers({ "MCP-Protocol-Version": "2026-07-28", "Mcp-Name": "usage" })]) {
    const o = await handleMessage(msg, h, TOOLS, echo);
    assert.equal(o.status, 400);
    assert.equal(o.body?.error?.code, ERR.HEADER_MISMATCH);
    assert.equal(o.body?.id, 5);
  }
});

test("modern version checks: header required and must match; unknown version lists supported", async () => {
  const msg = (v: string) => ({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { ...META, "io.modelcontextprotocol/protocolVersion": v } } });
  const noHeader = await handleMessage(msg("2026-07-28"), headers({ "Mcp-Method": "tools/list" }), TOOLS, echo);
  assert.equal(noHeader.body?.error?.code, ERR.HEADER_MISMATCH);
  const mismatch = await handleMessage(msg("2026-07-28"), headers({ "MCP-Protocol-Version": "2025-11-25", "Mcp-Method": "tools/list" }), TOOLS, echo);
  assert.equal(mismatch.body?.error?.code, ERR.HEADER_MISMATCH);
  const future = await handleMessage(msg("2099-01-01"), headers({ "MCP-Protocol-Version": "2099-01-01", "Mcp-Method": "tools/list" }), TOOLS, echo);
  assert.equal(future.status, 400);
  assert.equal(future.body?.error?.code, ERR.UNSUPPORTED_VERSION);
  assert.deepEqual((future.body?.error?.data as { requested: string }).requested, "2099-01-01");
  // Capabilities are required in _meta.
  const noCaps = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } }, modernH("tools/list"), TOOLS, echo);
  assert.equal(noCaps.body?.error?.code, ERR.INVALID_PARAMS);
  // A modern header without _meta is malformed, not silently legacy.
  const noMeta = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, modernH("tools/list"), TOOLS, echo);
  assert.equal(noMeta.status, 400);
  assert.equal(noMeta.body?.error?.code, ERR.INVALID_PARAMS);
});

test("modern: ping is gone and unknown methods are 404 -32601", async () => {
  for (const method of ["ping", "resources/list", "initialize/again"]) {
    const o = await handleMessage({ jsonrpc: "2.0", id: 1, method, params: { _meta: META } }, modernH(method), TOOLS, echo);
    assert.equal(o.status, 404, method);
    assert.equal(o.body?.error?.code, ERR.METHOD_NOT_FOUND);
  }
});

/* ---------------- tools/call errors */

test("unknown tool is a protocol error; bad arguments are a tool error the model can read", async () => {
  const h = headers();
  const unknown = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "delete_everything" } }, h, TOOLS, echo);
  assert.equal(unknown.body?.error?.code, ERR.INVALID_PARAMS);
  const bad = result(await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_people", arguments: {} } }, h, TOOLS, echo));
  assert.equal(bad.isError, true);
  assert.match((bad.content as { text: string }[])[0].text, /client/);
  const extra = result(await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "usage", arguments: { sql: "drop" } } }, h, TOOLS, echo));
  assert.equal(extra.isError, true);
  const failing: CallTool = async () => ({ error: "No client named that." });
  const te = result(await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "usage" } }, h, TOOLS, failing));
  assert.deepEqual([te.isError, (te.content as { text: string }[])[0].text], [true, "No client named that."]);
  const boom: CallTool = async () => {
    throw new Error("D1_ERROR: secret table detail");
  };
  const crash = await handleMessage({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "usage" } }, h, TOOLS, boom);
  assert.equal(crash.body?.error?.code, ERR.INTERNAL);
  assert.equal(crash.body?.id, 4);
  assert.ok(!JSON.stringify(crash.body).includes("secret table"), "internal errors don't leak");
});

test("validateArgs covers types, ranges, enums, arrays and unknown keys", () => {
  const schema = TOOLS.find((t) => t.name === "list_clients")!.inputSchema;
  assert.equal(validateArgs(schema, {}), null);
  assert.equal(validateArgs(schema, { status: ["overdue", "due_soon"], max_completion_percent: 80, limit: 10 }), null);
  assert.match(validateArgs(schema, { limit: 0 })!, /at least 1/);
  assert.match(validateArgs(schema, { limit: 2.5 })!, /whole number/);
  assert.match(validateArgs(schema, { status: ["late"] })!, /one of/);
  assert.match(validateArgs(schema, { status: "overdue" })!, /list/);
  assert.match(validateArgs(schema, { search: "x".repeat(81) })!, /too long/);
  assert.match(validateArgs(schema, { nope: 1 })!, /Unknown argument/);
  const people = TOOLS.find((t) => t.name === "list_people")!.inputSchema;
  assert.match(validateArgs(people, {})!, /Missing required argument "client"/);
  assert.match(validateArgs(people, { client: "x", status: "done" })!, /one of/);
});

test("Mcp-Name base64 sentinel decoding", () => {
  assert.equal(decodeHeaderValue("usage"), "usage");
  assert.equal(decodeHeaderValue(`=?base64?${btoa("Hello")}?=`), "Hello");
  assert.equal(decodeHeaderValue("=?base64?***?="), null);
  assert.equal(decodeHeaderValue("tab\u0001"), null);
});

test("tool descriptions are static and say nothing a caller could be told to override", () => {
  for (const t of TOOLS) {
    assert.ok(t.description.length > 40 && t.description.length < 900, t.name);
    assert.doesNotMatch(t.description, /ignore|system prompt|always call|must call/i, t.name);
  }
});
