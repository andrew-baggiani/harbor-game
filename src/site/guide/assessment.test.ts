import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ASSESSMENT, buildPlan, judgeTool, planToMarkdown, safeParse, blockedNames, approvedPolicyIds, type Assessment } from "./assessment.ts";
import { TOOLS, filterTools, NO_FILTERS, toolById } from "./tools.ts";
import { SOURCES } from "./sources.ts";

test("every tool and plan action cites sources that exist", () => {
  const ids = new Set(SOURCES.map((s) => s.id));
  for (const t of TOOLS) {
    for (const s of t.sources) assert.ok(ids.has(s), `${t.id} cites missing source ${s}`);
    for (const st of [...t.admin, ...t.businessChanges, ...(t.optOut ? [t.optOut] : [])]) if (st.src) assert.ok(ids.has(st.src), `${t.id} step cites ${st.src}`);
  }
  const everything: Assessment = { ...DEFAULT_ASSESSMENT, platform: "both", industry: "healthcare", tools: TOOLS.map((t) => t.id), agents: "yes", notetakers: "yes", tooling: { p1: true, defender: true, purview: true, mdm: true, dns: true, proxy: true, browser: true } };
  for (const x of buildPlan(everything).actions) for (const s of x.src) assert.ok(ids.has(s), `${x.id} cites ${s}`);
});

test("tool ids are unique and the directory filters work", () => {
  assert.equal(new Set(TOOLS.map((t) => t.id)).size, TOOLS.length);
  assert.equal(filterTools(TOOLS, NO_FILTERS).length, TOOLS.length);
  const baa = filterTools(TOOLS, { ...NO_FILTERS, baa: true });
  assert.ok(baa.length > 0 && baa.every((t) => t.baa === "yes"));
  assert.ok(filterTools(TOOLS, { ...NO_FILTERS, q: "deepseek" }).some((t) => t.id === "deepseek"));
});

test("personal accounts get replaced, unvetted foreign apps get blocked", () => {
  const a = DEFAULT_ASSESSMENT;
  assert.equal(judgeTool(toolById("copilot-personal")!, a).verdict, "replace");
  assert.equal(judgeTool(toolById("deepseek")!, a).verdict, "block");
  assert.equal(judgeTool(toolById("m365-copilot")!, a).verdict, "approve");
});

test("healthcare adds the BAA action and the Copilot web search action", () => {
  const p = buildPlan({ ...DEFAULT_ASSESSMENT, industry: "healthcare", platform: "m365" });
  assert.ok(p.actions.some((x) => x.id === "regulated"));
  assert.ok(p.actions.some((x) => x.id === "websearch"));
  assert.ok(p.regulated);
});

test("actions are ordered by phase", () => {
  const order = ["now", "next", "later"];
  const p = buildPlan({ ...DEFAULT_ASSESSMENT, tools: ["chatgpt", "deepseek", "hubspot"] });
  const phases = p.actions.map((x) => order.indexOf(x.phase));
  assert.deepEqual(phases, [...phases].sort((x, y) => x - y));
});

test("markdown export carries the client name and every phase heading in use", () => {
  const a = { ...DEFAULT_ASSESSMENT, client: "Kittredge Freight", msp: "Copperline Networks" };
  const md = planToMarkdown(a, buildPlan(a));
  assert.match(md, /Kittredge Freight/);
  assert.match(md, /Copperline Networks/);
  assert.match(md, /First two weeks/);
});

test("hand-off helpers and storage parsing", () => {
  const a = { ...DEFAULT_ASSESSMENT, tools: ["chatgpt", "deepseek"] };
  assert.ok(blockedNames(a).some((n) => n.startsWith("DeepSeek")));
  assert.ok(approvedPolicyIds(a).includes("chatgpt"));
  assert.equal(safeParse("{bad"), null);
  assert.deepEqual(safeParse(JSON.stringify({ tools: ["chatgpt", "nope"] }))?.tools, ["chatgpt"]);
});
