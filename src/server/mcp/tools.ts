// The MCP tools: definitions written for an AI caller, and handlers that shape what the REST API's data layer returns
// into short, capped answers. No database access here: every read goes through McpData (data.ts), which is bound to
// one API key's tenant and runs the same queries and tenant checks as /api/v1. That keeps this file unit-testable
// with plain Node (tools.test.ts) and keeps the MCP server a thin layer, not a second implementation.
//
// Safety rules for this file:
//   - Tool descriptions and schemas are static text. Nothing from the database is ever put into them.
//   - Customer-entered values (names, emails, org names) are cleaned before they go into a text summary: control,
//     bidi and zero-width characters removed, whitespace collapsed, length capped, Markdown neutralised.
//   - Every list is capped and paged with an opaque cursor.
import type { ClientSummary, Person } from "../api/data.ts";
import type { ToolDef, ToolResult } from "./protocol.ts";

/* ------------------------------------------------------------------ the data contract */

export type ClientRef = { id: string; name: string; domain: string | null };
export type Progress = {
  learners: number;
  completed: number;
  shifts: { id: string; name: string; required: boolean; completed: number; in_progress: number; not_started: number; completion_percent: number }[];
};
export type EvidenceInfo = {
  generated_at: string | null;
  period: { from: string | null; to: string | null };
  totals: { people: number; trained: number; decisions: number; correct: number; shifts_completed: number };
  scenarios: number;
  controls: { framework: string; control: string; decisions: number; people: number }[];
};
export type UsageRow = { client_id: string; name: string; active_learners: number; started_learners: number };
/** One decision a learner got wrong, with who made it. */
export type RiskyDecision = { client_id: string; user_id: string; email: string; name: string | null; choice_id: string | null; scenario_id: string | null; controls: string | null; ts: number };
export type DecisionCount = { client_id: string; choice_id: string | null; scenario_id: string | null; good: number; n: number };
export type ChoiceInfo = { scenario: string; skill: string; choice: string; ok: boolean };

/**
 * Everything the tools can read, already scoped to the key's owner (an MSP's clients, or one organization).
 * Implementations must refuse ids outside that tenant; tools also resolve every client argument through
 * findClient/clients first, so a foreign id is "not found" twice over.
 */
export interface McpData {
  owner: { kind: "partner" | "org"; id: string };
  origin: string;
  /** Owned clients by id, after `after`, at most limit + 1 (to tell if there's more). */
  clientIdsPage(after: string | null, limit: number): Promise<string[]>;
  /** Every owned client's id and name (capped at MAX_CLIENTS), for name lookups and filters. */
  clients(): Promise<ClientRef[]>;
  findClient(id: string): Promise<ClientRef | null>;
  summaries(ids: string[]): Promise<ClientSummary[]>;
  people(clientId: string): Promise<Person[]>;
  progress(clientId: string): Promise<Progress & { pace: string }>;
  evidence(clientId: string): Promise<EvidenceInfo>;
  usage(ids: string[]): Promise<UsageRow[]>;
  usageTotals(): Promise<{ clients: number; active_learners: number }>;
  decisionCounts(clientIds: string[], since: number): Promise<DecisionCount[]>;
  riskyDecisions(clientIds: string[], since: number, cap: number): Promise<RiskyDecision[]>;
  describeChoice(choiceId: string): ChoiceInfo | null;
}

export const MAX_CLIENTS = 2000;
const DAY = 86_400_000;

/* ------------------------------------------------------------------ cleaning customer data */

// C0/C1 controls, zero-width and bidi overrides, line/paragraph separators, BOM.
// eslint-disable-next-line no-control-regex -- removing control characters is the point
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

/** A customer-entered value, made safe to show as a plain value: one line, no hidden characters, capped. */
function plain(value: unknown, max: number): string {
  const s = String(value ?? "").replace(INVISIBLE, " ").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** A customer-entered value, made safe to show as a plain value: one line, no hidden characters, capped, and with the
 *  characters that make links, images and HTML escaped, so a learner-entered name can't turn into a clickable link or
 *  markup when the assistant renders its answer as Markdown. Ordinary punctuation stays readable. */
export function clean(value: unknown, max = 120): string {
  return plain(value, max).replace(/([\\`[\]<>])/g, "\\$1");
}

/** The same, for Markdown we hand back to paste somewhere: no links, emphasis, headings or HTML from the data. */
export function md(value: unknown, max = 120): string {
  return plain(value, max).replace(/([\\`*_{}[\]()<>#+!|~])/g, "\\$1");
}

/* ------------------------------------------------------------------ arguments and cursors */

const S = (description: string, extra: Record<string, unknown> = {}) => ({ type: "string", description, ...extra });
const I = (description: string, minimum: number, maximum: number, dflt: number) => ({ type: "integer", description, minimum, maximum, default: dflt });
const CLIENT_ARG = S("The client: its id (o_...) or its name as it appears in the portal, e.g. \"Pinecrest Credit Union\". A unique part of the name also works.", { maxLength: 120 });
const CURSOR_ARG = S("Leave out for the first page. To get the next page, pass next_cursor from the previous result unchanged.", { maxLength: 200 });

function encodeCursor(n: number): string {
  return btoa(`o:${n}`).replace(/=+$/, "");
}
function decodeCursor(c: unknown): number | null | false {
  if (c === undefined || c === null || c === "") return null;
  if (typeof c !== "string" || !/^[A-Za-z0-9+/]{1,40}$/.test(c)) return false;
  try {
    const m = /^o:(\d{1,7})$/.exec(atob(c));
    return m ? Number(m[1]) : false;
  } catch {
    return false;
  }
}
const BAD_CURSOR = "That cursor isn't valid. Use next_cursor from the previous result, or leave cursor out to start over.";

/** An offset page of an already-filtered list. */
function pageOf<T>(rows: T[], cursor: unknown, limit: number): { rows: T[]; next: string | null } | null {
  const start = decodeCursor(cursor);
  if (start === false) return null;
  const from = start ?? 0;
  const out = rows.slice(from, from + limit);
  return { rows: out, next: from + limit < rows.length ? encodeCursor(from + limit) : null };
}

/* ------------------------------------------------------------------ client lookup */

class ToolError extends Error {}

/** A client argument (id or name) to one of this tenant's clients, or a ToolError the model can act on. */
async function resolveClient(data: McpData, ref: unknown): Promise<ClientRef> {
  const raw = clean(ref, 120);
  if (!raw) throw new ToolError('Give a client: its id (o_...) or its name.');
  if (/^o_[A-Za-z0-9_]{1,78}$/.test(raw)) {
    const c = await data.findClient(raw);
    if (c) return c;
    // An id that isn't ours looks exactly like one that doesn't exist.
    throw new ToolError(`No client with id ${raw} for this key. Use list_clients to see the clients this key covers.`);
  }
  const all = await data.clients();
  const q = raw.toLowerCase();
  const exact = all.filter((c) => c.name.toLowerCase() === q);
  if (exact.length === 1) return exact[0];
  const partial = exact.length ? exact : all.filter((c) => c.name.toLowerCase().includes(q) || (c.domain ?? "").toLowerCase() === q);
  if (partial.length === 1) return partial[0];
  if (!partial.length) throw new ToolError(`No client named "${raw}" for this key. Use list_clients with search to look it up.`);
  const sample = partial.slice(0, 8).map((c) => `${clean(c.name, 60)} (${c.id})`).join("; ");
  throw new ToolError(`"${raw}" matches ${partial.length} clients: ${sample}. Call again with the client's id.`);
}

/** All owned client summaries, in chunks of 100 (the data layer's limit). */
async function allSummaries(data: McpData, ids?: string[]): Promise<ClientSummary[]> {
  const list = ids ?? (await data.clients()).map((c) => c.id);
  const out: ClientSummary[] = [];
  for (let i = 0; i < list.length; i += 100) out.push(...(await data.summaries(list.slice(i, i + 100))));
  return out;
}

/* ------------------------------------------------------------------ shaping */

export type Standing = "on_track" | "due_soon" | "overdue" | "complete" | "no_learners";
/** The portal's status pill, folded into the four states an MSP asks about. */
export function standingOf(status: ClientSummary["status"]): Standing {
  if (status === "complete" || status === "overdue" || status === "due_soon" || status === "no_learners") return status;
  return "on_track";
}
const STANDING_LABEL: Record<Standing, string> = { on_track: "on track", due_soon: "due soon", overdue: "overdue", complete: "complete", no_learners: "no learners yet" };

function daysUntil(iso: string | null, now: number): number | null {
  if (!iso) return null;
  return Math.ceil((Date.parse(iso) - now) / DAY);
}

function clientRow(c: ClientSummary, now: number) {
  return {
    id: c.id,
    name: c.name,
    domain: c.domain,
    standing: standingOf(c.status),
    status: c.status,
    active_learners: c.active_learners,
    completion_percent: c.completion_percent,
    learners: c.learners,
    due_at: c.due_at,
    days_until_due: daysUntil(c.due_at, now),
    last_activity_at: c.last_activity_at,
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function personRow(p: Person) {
  const req = p.shifts.filter((s) => s.required);
  return {
    id: p.id,
    name: p.name,
    email: p.email,
    status: p.status === "complete" ? "finished" : p.status,
    required_shifts_finished: `${req.filter((s) => s.status === "complete").length}/${req.length}`,
    enrolled_at: p.enrolled_at,
    last_activity_at: p.last_activity_at,
    shifts: p.shifts.map((s) => ({ id: s.id, name: s.name, required: s.required, status: s.status === "complete" ? "finished" : s.status })),
  };
}

const who = (p: { name: string | null; email: string }) => (p.name ? `${clean(p.name, 60)} <${clean(p.email, 120)}>` : clean(p.email, 120));

/* ------------------------------------------------------------------ topics */

type Topic = { id: string; label: string; skills: string[] };
/** How scenario skills group into the topics an MSP talks about. Unknown skills fall into their own topic. */
export const TOPICS: Topic[] = [
  { id: "payment_fraud", label: "Payment and invoice fraud", skills: ["payment-fraud", "payroll-diversion", "segregation-of-duties"] },
  { id: "mfa_and_sign_in", label: "MFA codes and sign-in approvals", skills: ["authentication", "login-monitoring", "privileged-mfa", "mfa-reenrollment", "agent-credentials"] },
  { id: "phishing", label: "Phishing and smishing", skills: ["phishing", "smishing", "ai-consent-phishing", "ai-amplified-links"] },
  { id: "phone_and_identity", label: "Phone calls and identity checks", skills: ["vishing", "identity-verification", "deepfake-hiring"] },
  { id: "usb_and_devices", label: "USB drives and lost devices", skills: ["removable-media", "asset-loss"] },
  { id: "physical", label: "Physical security and clean desk", skills: ["physical-social-engineering", "physical-access", "clean-desk"] },
  { id: "data_handling", label: "Data handling and sharing", skills: ["data-exposure", "data-handling", "data-sharing", "data-classification", "disclosure", "oversharing"] },
  { id: "updates_and_changes", label: "Updates and change control", skills: ["patching", "change-control"] },
  { id: "access_and_admin", label: "Access and admin rights", skills: ["access-control", "least-privilege", "separate-admin", "remote-access", "shadow-it"] },
  { id: "incidents", label: "Incident reporting and insider risk", skills: ["incident-reporting", "incident-response", "insider-risk"] },
  { id: "remote_work", label: "Remote work, travel and home networks", skills: ["remote-work", "home-network"] },
  {
    id: "ai_tools",
    label: "AI tools and agents",
    skills: ["ai-oversharing", "prompt-injection", "shadow-ai", "ai-app-consent", "ai-output-check", "fake-ai-tools", "rogue-agent", "summary-injection", "ai-supply-chain"],
  },
];
const TOPIC_BY_SKILL = new Map(TOPICS.flatMap((t) => t.skills.map((s) => [s, t] as const)));
export function topicOf(skill: string): Topic {
  return TOPIC_BY_SKILL.get(skill) ?? { id: skill.replace(/[^a-z0-9]+/gi, "_").toLowerCase() || "other", label: skill ? skill.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase()) : "Other", skills: [skill] };
}

/** Framework controls on a decision, as "framework control" strings. */
function controlsOf(raw: string | null): string[] {
  try {
    const v = raw ? JSON.parse(raw) : {};
    if (!v || typeof v !== "object" || Array.isArray(v)) return [];
    return Object.entries(v as Record<string, unknown>).flatMap(([fw, ids]) => (Array.isArray(ids) ? ids.map((i) => `${clean(fw, 30)} ${clean(i, 40)}`) : []));
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ definitions */

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const def = (name: string, title: string, description: string, properties: Record<string, unknown>, required: string[] = []): ToolDef => ({
  name,
  title,
  description,
  inputSchema: { type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false },
  annotations: { title, ...READ },
});

const STANDING_ENUM = ["on_track", "due_soon", "overdue", "complete", "no_learners"];

export const TOOLS: ToolDef[] = [
  def(
    "list_clients",
    "List clients",
    "Lists the clients this key covers (an MSP's client organizations, or the one organization for a direct customer) with active learners, completion percent, due date and standing: on_track, due_soon (due within 3 days), overdue, complete or no_learners. Filter by standing, by a completion ceiling (e.g. under 80%) or by name. Sorted by name. Use this first to find a client's id.",
    {
      status: { type: "array", description: "Only clients in these standings. Leave out for all.", items: { type: "string", enum: STANDING_ENUM }, maxItems: 5 },
      max_completion_percent: I("Only clients whose completion is below this percent, e.g. 80 for \"under 80%\".", 1, 100, 100),
      search: S("Only clients whose name or domain contains this text (case-insensitive).", { maxLength: 80 }),
      limit: I("How many clients per page.", 1, 50, 25),
      cursor: CURSOR_ARG,
    },
  ),
  def(
    "get_client",
    "Get a client",
    "One client's summary: standing, completion, learners, due date, last activity, the training program it is on (pace, window and the shifts in order) and completion per shift.",
    { client: CLIENT_ARG },
    ["client"],
  ),
  def(
    "list_people",
    "List a client's learners",
    "Lists one client's learners with their overall status (not_started, in_progress, finished), required shifts finished (e.g. 3/5), last activity and the status of every shift. Filter by status or by name/email.",
    {
      client: CLIENT_ARG,
      status: S("Only learners with this overall status.", { enum: ["not_started", "in_progress", "finished"] }),
      search: S("Only learners whose name or email contains this text.", { maxLength: 80 }),
      limit: I("How many learners per page.", 1, 50, 25),
      cursor: CURSOR_ARG,
    },
    ["client"],
  ),
  def(
    "client_progress",
    "Client progress by shift",
    "Per-shift completion for one client: for each shift in its program (and any optional shifts people took), how many learners finished, are in progress or haven't started, and the percent finished.",
    { client: CLIENT_ARG },
    ["client"],
  ),
  def(
    "training_risk",
    "Risky decisions",
    "The decisions learners got wrong most often in the training scenarios, grouped by topic (payment and invoice fraud, MFA codes and sign-in approvals, phishing, USB drives, phone calls, data handling, AI tools and others) with the framework controls involved and who made each risky call (name, email, client, the choice they made and when). For one client, or every client this key covers when client is left out. Filter by topic: a topic id from a previous result or a word such as \"mfa\", \"wire\", \"usb\" or \"sign-in\".",
    {
      client: { ...CLIENT_ARG, description: "Limit to one client (id or name). Leave out for every client this key covers." },
      topic: S("Only this topic: a topic id (e.g. mfa_and_sign_in) or a word to match against topics, scenarios and choices.", { maxLength: 60 }),
      since_days: I("Only decisions from the last this many days.", 1, 3650, 365),
      max_people_per_topic: I("How many people to list under each topic (most recent first).", 0, 50, 10),
    },
  ),
  def(
    "evidence_summary",
    "Evidence pack summary",
    "What a client's training evidence pack contains (period covered, people trained, decisions recorded and how many were correct, shifts completed, frameworks and controls covered) and the API links to fetch the full pack (JSON) and the decision log (CSV) with the same API key. The pack itself is not returned here.",
    { client: CLIENT_ARG },
    ["client"],
  ),
  def(
    "usage",
    "Billable learners",
    "Active learners per client right now, the count seats are billed on, plus how many have started, and totals across every client this key covers. Use for billing and PSA reconciliation.",
    { limit: I("How many clients per page.", 1, 100, 50), cursor: CURSOR_ARG },
  ),
  def(
    "overdue_report",
    "Overdue report",
    "A ready-to-paste Markdown summary of clients that are overdue (and, unless turned off, due within 3 days), each with its due date, completion and the learners who haven't finished and when they were last active. Most overdue first.",
    {
      include_due_soon: { type: "boolean", description: "Also include clients due within 3 days. Default true.", default: true },
      max_clients: I("At most this many clients.", 1, 25, 10),
      max_people_per_client: I("At most this many unfinished learners listed per client.", 0, 50, 10),
    },
  ),
];

/* ------------------------------------------------------------------ handlers */

type Args = Record<string, unknown>;
const int = (v: unknown, d: number) => (typeof v === "number" && Number.isInteger(v) ? v : d);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

async function listClients(data: McpData, a: Args, now: number): Promise<ToolResult> {
  const limit = int(a.limit, 25);
  const wanted = Array.isArray(a.status) && a.status.length ? new Set(a.status as string[]) : null;
  const ceiling = typeof a.max_completion_percent === "number" ? a.max_completion_percent : null;
  const search = str(a.search)?.toLowerCase() ?? null;
  const all = await data.clients();
  const named = search ? all.filter((c) => c.name.toLowerCase().includes(search) || (c.domain ?? "").toLowerCase().includes(search)) : all;
  let rows = (await allSummaries(data, named.map((c) => c.id))).map((c) => clientRow(c, now));
  if (wanted) rows = rows.filter((r) => wanted.has(r.standing));
  if (ceiling !== null && ceiling < 100) rows = rows.filter((r) => r.completion_percent < ceiling);
  rows.sort((x, y) => x.name.localeCompare(y.name) || (x.id < y.id ? -1 : 1));
  const p = pageOf(rows, a.cursor, limit);
  if (!p) return { error: BAD_CURSOR };
  const counts = Object.fromEntries(STANDING_ENUM.map((s) => [s, rows.filter((r) => r.standing === s).length]));
  const lines = p.rows.map((r) => `- ${clean(r.name, 80)} (${r.id}): ${r.completion_percent}% of ${plural(r.active_learners, "learner")}, ${STANDING_LABEL[r.standing]}${r.due_at ? `, due ${r.due_at.slice(0, 10)}` : ""}`);
  const summary = [
    `${plural(rows.length, "client")} match${rows.length === 1 ? "es" : ""}${all.length >= MAX_CLIENTS ? ` (only the first ${MAX_CLIENTS} clients were searched)` : ""}. Overdue ${counts.overdue}, due soon ${counts.due_soon}, on track ${counts.on_track}, complete ${counts.complete}, no learners ${counts.no_learners}.`,
    ...lines,
    p.next ? `More: call again with cursor "${p.next}".` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return { summary, data: { clients: p.rows, total_matching: rows.length, counts_by_standing: counts, next_cursor: p.next, as_of: new Date(now).toISOString() } };
}

async function getClient(data: McpData, a: Args, now: number): Promise<ToolResult> {
  const c = await resolveClient(data, a.client);
  const [s] = await data.summaries([c.id]);
  if (!s) throw new ToolError(`No client with id ${c.id} for this key.`);
  const prog = await data.progress(c.id);
  const row = clientRow(s, now);
  const summary = `${clean(s.name, 80)} (${s.id}) is ${STANDING_LABEL[row.standing]}: ${s.completion_percent}% of ${plural(s.active_learners, "learner")} finished (${s.learners.in_progress} in progress, ${s.learners.not_started} not started)${s.due_at ? `, due ${s.due_at.slice(0, 10)}${row.days_until_due !== null ? ` (${row.days_until_due < 0 ? `${-row.days_until_due} days ago` : `in ${row.days_until_due} days`})` : ""}` : ""}. Program: ${s.program.shifts.map((x) => x.name).join(", ")} (${s.program.pace}).`;
  return {
    summary,
    data: {
      client: { ...row, created_at: s.created_at },
      program: {
        pace: s.program.pace,
        window_days: s.program.window_days,
        fixed_due_at: s.program.fixed_due_at,
        shifts: s.program.shifts,
        package: s.program.package,
        phishing_and_email_fraud: s.program.phishing_and_email_fraud,
      },
      shifts: prog.shifts,
      as_of: new Date(now).toISOString(),
    },
  };
}

async function listPeople(data: McpData, a: Args): Promise<ToolResult> {
  const c = await resolveClient(data, a.client);
  const want = str(a.status);
  const search = str(a.search)?.toLowerCase() ?? null;
  let rows = (await data.people(c.id)).map(personRow);
  const total = rows.length;
  if (want) rows = rows.filter((p) => p.status === want);
  if (search) rows = rows.filter((p) => p.email.toLowerCase().includes(search) || (p.name ?? "").toLowerCase().includes(search));
  rows.sort((x, y) => (x.name ?? x.email).localeCompare(y.name ?? y.email));
  const p = pageOf(rows, a.cursor, int(a.limit, 25));
  if (!p) return { error: BAD_CURSOR };
  const lines = p.rows.map((r) => `- ${who(r)}: ${r.status.replace("_", " ")}, ${r.required_shifts_finished} required shifts${r.last_activity_at ? `, last active ${r.last_activity_at.slice(0, 10)}` : ", never active"}`);
  const summary = [`${clean(c.name, 80)}: ${plural(rows.length, "learner")}${want || search ? ` match (of ${total})` : ""}.`, ...lines, p.next ? `More: call again with cursor "${p.next}".` : ""].filter(Boolean).join("\n");
  return { summary, data: { client: { id: c.id, name: c.name }, people: p.rows, total_matching: rows.length, total_learners: total, next_cursor: p.next } };
}

async function clientProgress(data: McpData, a: Args, now: number): Promise<ToolResult> {
  const c = await resolveClient(data, a.client);
  const prog = await data.progress(c.id);
  const lines = prog.shifts.map((s) => `- ${s.name}${s.required ? "" : " (optional)"}: ${s.completed}/${prog.learners} finished (${s.completion_percent}%), ${s.in_progress} in progress, ${s.not_started} not started`);
  return {
    summary: [`${clean(c.name, 80)}: ${prog.completed} of ${plural(prog.learners, "learner")} finished the program.`, ...lines].join("\n"),
    data: { client: { id: c.id, name: c.name }, learners: prog.learners, completed: prog.completed, pace: prog.pace, shifts: prog.shifts, as_of: new Date(now).toISOString() },
  };
}

async function trainingRisk(data: McpData, a: Args, now: number): Promise<ToolResult> {
  const one = a.client !== undefined && a.client !== null && a.client !== "" ? await resolveClient(data, a.client) : null;
  const scope = one ? [one] : await data.clients();
  const names = new Map(scope.map((c) => [c.id, c.name]));
  const ids = scope.map((c) => c.id);
  const since = now - int(a.since_days, 365) * DAY;
  const perTopic = int(a.max_people_per_topic, 10);
  const topicQ = str(a.topic)?.toLowerCase() ?? null;

  const counts = await data.decisionCounts(ids, since);
  const wrong = await data.riskyDecisions(ids, since, 5000);

  type Agg = { topic: Topic; decisions: number; wrong: number; controls: Map<string, number>; scenarios: Map<string, { scenario: string; choice: string; wrong: number }>; people: RiskyDecision[]; who: Set<string> };
  const agg = new Map<string, Agg>();
  const info = (choice: string | null, scenario: string | null) => (choice ? data.describeChoice(choice) : null) ?? { scenario: scenario ?? "Unknown scenario", skill: "", choice: choice ?? "unknown", ok: false };
  const matches = (t: Topic, i: ChoiceInfo) =>
    !topicQ || t.id === topicQ || t.label.toLowerCase().includes(topicQ) || t.skills.some((s) => s.includes(topicQ)) || i.scenario.toLowerCase().includes(topicQ) || i.choice.toLowerCase().includes(topicQ);
  const slot = (t: Topic) => {
    let g = agg.get(t.id);
    if (!g) agg.set(t.id, (g = { topic: t, decisions: 0, wrong: 0, controls: new Map(), scenarios: new Map(), people: [], who: new Set() }));
    return g;
  };
  let totalDecisions = 0;
  let totalWrong = 0;
  for (const c of counts) {
    const i = info(c.choice_id, c.scenario_id);
    const t = topicOf(i.skill);
    if (!matches(t, i)) continue;
    const g = slot(t);
    g.decisions += c.n;
    totalDecisions += c.n;
    if (!c.good) {
      g.wrong += c.n;
      totalWrong += c.n;
    }
  }
  for (const d of wrong) {
    const i = info(d.choice_id, d.scenario_id);
    const t = topicOf(i.skill);
    if (!matches(t, i)) continue;
    const g = slot(t);
    for (const k of controlsOf(d.controls)) g.controls.set(k, (g.controls.get(k) ?? 0) + 1);
    const key = `${i.scenario}|${i.choice}`;
    const sc = g.scenarios.get(key) ?? { scenario: i.scenario, choice: i.choice, wrong: 0 };
    sc.wrong++;
    g.scenarios.set(key, sc);
    g.people.push(d);
    g.who.add(`${d.client_id}|${d.user_id}`);
  }
  const topics = [...agg.values()]
    .filter((g) => g.wrong > 0)
    .sort((x, y) => y.wrong - x.wrong || x.topic.label.localeCompare(y.topic.label))
    .slice(0, 15)
    .map((g) => ({
      topic: g.topic.id,
      label: g.topic.label,
      wrong: g.wrong,
      decisions: g.decisions,
      error_rate_percent: g.decisions ? Math.round((g.wrong / g.decisions) * 100) : 0,
      people_with_risky_calls: g.who.size,
      risky_choices: [...g.scenarios.values()].sort((x, y) => y.wrong - x.wrong).slice(0, 5),
      controls: [...g.controls.entries()].sort((x, y) => y[1] - x[1]).slice(0, 8).map(([control, n]) => ({ control, wrong: n })),
      people: g.people
        .sort((x, y) => y.ts - x.ts)
        .slice(0, perTopic)
        .map((d) => {
          const i = info(d.choice_id, d.scenario_id);
          return { name: d.name, email: d.email, client_id: d.client_id, client: names.get(d.client_id) ?? null, scenario: i.scenario, choice: i.choice, at: new Date(d.ts).toISOString() };
        }),
    }));
  const controls = new Map<string, number>();
  for (const t of agg.values()) for (const [k, n] of t.controls) controls.set(k, (controls.get(k) ?? 0) + n);
  const scopeName = one ? clean(one.name, 80) : `${plural(scope.length, "client")}`;
  const lines = topics.map((t) => {
    const top = t.risky_choices[0];
    const ppl = t.people.slice(0, 5).map((p) => `${p.name ? clean(p.name, 40) : clean(p.email, 60)}${one ? "" : ` (${clean(p.client ?? "", 40)})`}`);
    return `- ${t.label}: ${t.wrong} wrong of ${t.decisions} (${t.error_rate_percent}%), ${plural(t.people_with_risky_calls, "person", "people")}. Most common: "${clean(top?.choice ?? "", 60)}" in ${clean(top?.scenario ?? "", 60)}.${ppl.length ? ` Recent: ${ppl.join(", ")}.` : ""}`;
  });
  const summary = topics.length
    ? [`Risky decisions for ${scopeName} since ${new Date(since).toISOString().slice(0, 10)}${topicQ ? ` matching "${clean(topicQ, 40)}"` : ""}: ${totalWrong} wrong of ${totalDecisions}.`, ...lines].join("\n")
    : `No risky decisions for ${scopeName} since ${new Date(since).toISOString().slice(0, 10)}${topicQ ? ` matching "${clean(topicQ, 40)}"` : ""} (${totalDecisions} decisions recorded).`;
  return {
    summary,
    data: {
      scope: one ? { client: { id: one.id, name: one.name } } : { clients: scope.length, truncated: scope.length >= MAX_CLIENTS },
      since: new Date(since).toISOString(),
      topic_filter: topicQ,
      totals: { decisions: totalDecisions, wrong: totalWrong, error_rate_percent: totalDecisions ? Math.round((totalWrong / totalDecisions) * 100) : 0 },
      topics,
      controls: [...controls.entries()].sort((x, y) => y[1] - x[1]).slice(0, 15).map(([control, n]) => ({ control, wrong: n })),
      as_of: new Date(now).toISOString(),
    },
  };
}

async function evidenceSummary(data: McpData, a: Args): Promise<ToolResult> {
  const c = await resolveClient(data, a.client);
  const e = await data.evidence(c.id);
  const base = `${data.origin}/api/v1/clients/${c.id}/evidence`;
  const frameworks = [...new Set(e.controls.map((x) => x.framework))];
  const t = e.totals;
  const summary = `${clean(c.name, 80)} evidence pack${e.period.from ? ` (${e.period.from.slice(0, 10)} to ${(e.period.to ?? "").slice(0, 10)})` : ""}: ${t.trained} of ${plural(t.people, "learner")} trained, ${t.shifts_completed} shifts completed, ${t.decisions} decisions recorded (${t.correct} correct), ${plural(e.controls.length, "control")} across ${frameworks.join(", ") || "no frameworks yet"}. Fetch the full pack with GET ${base}/pack and the decision log with GET ${base}/decisions.csv, using the same Authorization: Bearer key.`;
  return {
    summary,
    data: {
      client: { id: c.id, name: c.name },
      generated_at: e.generated_at,
      period: e.period,
      totals: t,
      scenarios_covered: e.scenarios,
      frameworks,
      controls: e.controls.slice(0, 60),
      links: {
        evidence_pack_json: `${base}/pack`,
        decision_log_csv: `${base}/decisions.csv`,
        evidence_summary_json: base,
        portal_page: `${data.origin}/evidence?org=${c.id}`,
        how_to_fetch: "GET with header Authorization: Bearer <the same API key>. The portal page needs a signed-in admin and prints to PDF.",
      },
    },
  };
}

async function usageTool(data: McpData, a: Args, now: number): Promise<ToolResult> {
  const limit = int(a.limit, 50);
  const all = [...(await data.clients())].sort((x, y) => (x.id < y.id ? -1 : 1));
  const p = pageOf(all, a.cursor, limit);
  if (!p) return { error: BAD_CURSOR };
  const rows = await data.usage(p.rows.map((c) => c.id));
  const totals = await data.usageTotals();
  const lines = rows.map((r) => `- ${clean(r.name, 80)} (${r.client_id}): ${r.active_learners} active, ${r.started_learners} started`);
  return {
    summary: [`${totals.active_learners} active learners across ${plural(totals.clients, "client")} as of ${new Date(now).toISOString().slice(0, 10)}.`, ...lines, p.next ? `More: call again with cursor "${p.next}".` : ""].filter(Boolean).join("\n"),
    data: {
      clients: rows,
      totals,
      next_cursor: p.next,
      as_of: new Date(now).toISOString(),
      counting: "active_learners is everyone enrolled as a learner right now (what seats are measured by). started_learners have recorded at least one decision.",
    },
  };
}

async function overdueReport(data: McpData, a: Args, now: number): Promise<ToolResult> {
  const withSoon = a.include_due_soon !== false;
  const maxClients = int(a.max_clients, 10);
  const maxPeople = int(a.max_people_per_client, 10);
  const all = (await allSummaries(data)).map((c) => clientRow(c, now));
  const hit = all
    .filter((c) => c.standing === "overdue" || (withSoon && c.standing === "due_soon"))
    .sort((x, y) => (x.standing === y.standing ? 0 : x.standing === "overdue" ? -1 : 1) || (x.due_at ?? "").localeCompare(y.due_at ?? ""));
  const shown = hit.slice(0, maxClients);
  const out = [];
  for (const c of shown) {
    const people = (await data.people(c.id)).filter((p) => p.status !== "complete").map(personRow);
    people.sort((x, y) => (x.last_activity_at ?? "").localeCompare(y.last_activity_at ?? ""));
    out.push({ ...c, unfinished_learners: people.length, behind: people.slice(0, maxPeople).map((p) => ({ name: p.name, email: p.email, status: p.status, required_shifts_finished: p.required_shifts_finished, last_activity_at: p.last_activity_at })) });
  }
  const overdueN = hit.filter((c) => c.standing === "overdue").length;
  const soonN = hit.length - overdueN;
  const date = new Date(now).toISOString().slice(0, 10);
  const md_ = [`**Security awareness training: overdue${withSoon ? " and due soon" : ""} (${date})**`, "", `${plural(overdueN, "client")} overdue${withSoon ? `, ${soonN} due within 3 days` : ""}.`];
  for (const c of out) {
    const when = c.days_until_due === null ? "" : c.days_until_due < 0 ? `${-c.days_until_due} days overdue` : c.days_until_due === 0 ? "due today" : `due in ${c.days_until_due} days`;
    md_.push("", `**${md(c.name, 80)}**: ${c.completion_percent}% complete, ${when} (due ${c.due_at?.slice(0, 10) ?? "n/a"}), ${c.unfinished_learners} of ${c.active_learners} not finished`);
    for (const p of c.behind)
      md_.push(`- ${p.name ? `${md(p.name, 60)} (${md(p.email, 120)})` : md(p.email, 120)}: ${p.status.replace("_", " ")}, ${p.required_shifts_finished} shifts, ${p.last_activity_at ? `last active ${p.last_activity_at.slice(0, 10)}` : "never started"}`);
    if (c.unfinished_learners > c.behind.length) md_.push(`- …and ${c.unfinished_learners - c.behind.length} more`);
  }
  if (hit.length > shown.length) md_.push("", `${hit.length - shown.length} more clients not shown; raise max_clients or use list_clients with status.`);
  if (!hit.length) md_.push("", "Nobody is overdue. Nice.");
  return {
    summary: md_.join("\n"),
    data: { as_of: new Date(now).toISOString(), overdue_clients: overdueN, due_soon_clients: soonN, clients: out, more_clients: Math.max(0, hit.length - shown.length) },
  };
}

/** Runs a tool for one key's tenant. Tool problems come back as { error } for the model to read. */
export async function runTool(data: McpData, name: string, args: Args, now = Date.now()): Promise<ToolResult & { client?: string }> {
  try {
    switch (name) {
      case "list_clients":
        return await listClients(data, args, now);
      case "get_client":
        return await getClient(data, args, now);
      case "list_people":
        return await listPeople(data, args);
      case "client_progress":
        return await clientProgress(data, args, now);
      case "training_risk":
        return await trainingRisk(data, args, now);
      case "evidence_summary":
        return await evidenceSummary(data, args);
      case "usage":
        return await usageTool(data, args, now);
      case "overdue_report":
        return await overdueReport(data, args, now);
      default:
        return { error: `Unknown tool: ${clean(name, 40)}` };
    }
  } catch (err) {
    if (err instanceof ToolError) return { error: err.message };
    throw err;
  }
}
