import type { D1Database } from "@/server/env";
import { assertOrgAdmin, type Access } from "@/server/db";
import { brandForPartner, type Brand } from "@/server/brand";
import { NEWHIRE, SHIFTS, weekScenarios } from "@/content/week";
import { SCENARIOS } from "@/content/scenarioNames";
import { mondayScenarios } from "@/game/scenarios";
import { minutesFor } from "@/content/week/order";
import { DRILL_ID, EXPRESS_ID, PHISHING_LINE, packageDef, type PackageId, type PhishKind } from "@/content/week/packages";
import { programMinutes } from "@/content/week/program";
import { orgProgram } from "@/server/program";
import { playbookForOrg, playbookTimeline } from "@/server/playbook";
import { coveredTopics, practicedStatement, scenarioLine, summaryRows, TOPIC_OF, type Playbook, type PlaybookTopic } from "@/content/playbook";

/** What the package says about phishing, and the controls its phishing decisions map to (from the scenario content). */
export type PhishingEvidence = {
  line: string;
  covered: true;
  items: { scenario: string; label: string; kinds: PhishKind[]; decisions: number; correct: number }[];
  controls: { framework: string; control: string }[];
};

const ALL_SCENARIOS = [...mondayScenarios, ...weekScenarios] as { id: string; controls: Record<string, string[]> }[];

export function phishingEvidence(pkg: PackageId, decided: Map<string, { decisions: number; correct: number }> = new Map()): PhishingEvidence {
  const def = packageDef(pkg);
  const ctrl = new Map<string, { framework: string; control: string }>();
  for (const item of def.phishing) {
    const sc = ALL_SCENARIOS.find((s) => s.id === item.scenario);
    for (const [framework, ids] of Object.entries(sc?.controls ?? {})) for (const control of ids) ctrl.set(`${framework}|${control}`, { framework, control });
  }
  return {
    line: PHISHING_LINE,
    covered: true,
    items: def.phishing.map((p) => ({ scenario: p.scenario, label: p.label, kinds: p.kinds, ...(decided.get(p.scenario) ?? { decisions: 0, correct: 0 }) })),
    controls: [...ctrl.values()].sort((x, y) => x.framework.localeCompare(y.framework) || x.control.localeCompare(y.control, undefined, { numeric: true })),
  };
}

/** Minutes a finished shift took: the time the learner's record says, else the shift's estimate for how it was taken. */
export function minutesOf(shift: string, xapi: string | null): number {
  try {
    const r = (JSON.parse(xapi ?? "{}") as { result?: { extensions?: Record<string, unknown> } }).result?.extensions ?? {};
    const secs = Number(r["https://dryruncyber.com/xapi/on-task-seconds"] ?? 0) + Number(r["https://dryruncyber.com/xapi/exploring-seconds"] ?? 0);
    if (secs > 0) return Math.max(1, Math.round(secs / 60));
    return minutesFor(shift, r["https://dryruncyber.com/xapi/mode"] === "course" ? "course" : "game");
  } catch {
    return minutesFor(shift);
  }
}

/** A client's training evidence on one page: who trained, what they decided, and which controls that covers.
 *  Built from the decision log, so it says only what people actually did. */
export type EvidencePack = {
  org: { id: string; name: string };
  partner: { name: string | null; brand: Brand | null };
  generatedAt: number;
  period: { from: number | null; to: number | null };
  totals: { people: number; trained: number; decisions: number; correct: number; shiftsCompleted: number; minutesCompleted: number; drills: number };
  /** The package the client is on, how long it asks of each person a year, and what it covers. */
  program: { package: PackageId; name: string; minutesPerPerson: { game: number; course: number }; shifts: string[]; extras: { newHire: boolean; drills: boolean } };
  phishing: PhishingEvidence;
  /** shiftDecisions: for each completed shift, the decisions in the run that completed it (a completion with fewer
   *  decisions than the shift has beats would stand out here). */
  people: { email: string; name: string | null; shifts: string[]; shiftDecisions: { shift: string; decisions: number }[]; decisions: number; correct: number; lastActive: number | null; minutes: number }[];
  scenarios: { id: string; label: string; decisions: number; correct: number }[];
  controls: { framework: string; control: string; decisions: number; people: number }[];
  /** The client's own procedures ("Your playbook") as they stood on the last training date, and what was practiced
   *  against them. statement is "" when the playbook had no procedures or nobody made a decision it covers. */
  playbook: PlaybookEvidence;
};

export type PlaybookEvidence = {
  asOf: number;
  companyName: string;
  rows: { label: string; value: string }[];
  topics: PlaybookTopic[];
  /** Decisions made on scenarios the playbook spoke to, while it did. */
  practiced: number;
  statement: string;
  /** True when the playbook today reads differently from the one on the training date. */
  changedSince: boolean;
};

function sameRows(a: Playbook, b: Playbook) {
  return JSON.stringify(summaryRows(a)) === JSON.stringify(summaryRows(b));
}

const LABELS = new Map<string, string>();
for (const s of SCENARIOS) LABELS.set(s.id, `Monday: ${s.name}`);
for (const sh of SHIFTS) for (const b of sh.beats) LABELS.set(b.scenario.id, `${sh.kind === "track" ? `${sh.day} track` : sh.day}: ${b.scenario.prompt.who}`);
for (const b of NEWHIRE.beats) LABELS.set(b.scenario.id, LABELS.get(b.scenario.id) ?? b.scenario.id);
const SHIFT_NAMES = new Map<string, string>([
  ["monday", "Monday"],
  [EXPRESS_ID, "Monday Express"],
  ["sunday", "Sunday"],
  ...[...SHIFTS, NEWHIRE].map((s) => [s.id, s.day] as [string, string]),
]);

export async function evidencePack(db: D1Database, a: Access, orgId: string): Promise<EvidencePack> {
  const org = await assertOrgAdmin(db, a, orgId);
  const partner = org.partner_id
    ? await db.prepare("SELECT name FROM partners WHERE id = ?").bind(org.partner_id).first<{ name: string }>()
    : null;
  const brand = await brandForPartner(db, org.partner_id);

  const { results: team } = await db
    .prepare("SELECT u.id, u.email, m.display_name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? AND m.role = 'learner' ORDER BY u.email")
    .bind(orgId)
    .all<{ id: string; email: string; display_name: string | null }>();
  const { results: events } = await db
    .prepare(
      "SELECT user_id, run_id, ts, shift, kind, scenario_id, good, controls, CASE WHEN kind = 'shift_complete' THEN xapi END AS xapi FROM events WHERE org_id = ? ORDER BY ts",
    )
    .bind(orgId)
    .all<{ user_id: string; run_id: string; ts: number; shift: string; kind: string; scenario_id: string | null; good: number | null; controls: string | null; xapi: string | null }>();
  // Decisions per run, to show how many stood behind each completion.
  const perRun = decisionsPerRun(events.map((e) => ({ who: e.user_id, run_id: e.run_id, kind: e.kind, scenario_id: e.scenario_id })));
  const program = await orgProgram(db, orgId);

  const people = new Map(
    team.map((t) => [
      t.id,
      { email: t.email, name: t.display_name, shifts: new Set<string>(), shiftDecisions: new Map<string, number>(), decisions: 0, correct: 0, lastActive: null as number | null, minutes: 0, done: new Map<string, number>() },
    ]),
  );
  let drills = 0;
  const scen = new Map<string, { decisions: number; correct: number }>();
  const ctrl = new Map<string, { framework: string; control: string; decisions: number; people: Set<string> }>();
  let from: number | null = null;
  let to: number | null = null;
  for (const e of events) {
    from = from === null ? e.ts : Math.min(from, e.ts);
    to = to === null ? e.ts : Math.max(to, e.ts);
    const p = people.get(e.user_id);
    if (p) p.lastActive = Math.max(p.lastActive ?? 0, e.ts);
    if (e.kind === "shift_complete") {
      const name = SHIFT_NAMES.get(e.shift) ?? e.shift;
      p?.shifts.add(name);
      // Sunday's sort records no decisions: its answers are scored with the completion itself.
      const n = e.shift === "sunday" ? null : (perRun.get(`${e.user_id}|${e.run_id}`)?.size ?? 0);
      if (p && n !== null) p.shiftDecisions.set(name, Math.max(p.shiftDecisions.get(name) ?? 0, n));
      // Minutes completed: each finished shift once (the latest completion's time), however many replays.
      p?.done.set(e.shift, minutesOf(e.shift, e.xapi));
      continue;
    }
    if (e.shift === DRILL_ID && e.kind === "decision") drills++;
    if (!e.scenario_id) continue;
    const s = scen.get(e.scenario_id) ?? { decisions: 0, correct: 0 };
    s.decisions++;
    if (e.good) s.correct++;
    scen.set(e.scenario_id, s);
    if (p) {
      p.decisions++;
      if (e.good) p.correct++;
    }
    let mapped: Record<string, string[]> = {};
    try {
      const parsed = e.controls ? JSON.parse(e.controls) : {};
      mapped = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      mapped = {};
    }
    for (const [fw, ids] of Object.entries(mapped)) {
      for (const id of Array.isArray(ids) ? ids : []) {
        const k = `${fw}|${id}`;
        const c = ctrl.get(k) ?? { framework: fw, control: id, decisions: 0, people: new Set<string>() };
        c.decisions++;
        c.people.add(e.user_id);
        ctrl.set(k, c);
      }
    }
  }

  // The playbook in force on the last training date, and the decisions that practiced it (each against the playbook
  // as it stood when it was made).
  const asOf = to ?? Date.now();
  const [then, now, at] = await Promise.all([playbookForOrg(db, orgId, to ?? undefined), playbookForOrg(db, orgId), playbookTimeline(db, orgId)]);
  const shown = to === null ? now : then;
  let practiced = 0;
  for (const e of events) if (e.kind === "decision" && e.scenario_id && TOPIC_OF[e.scenario_id] && scenarioLine(at(e.ts), e.scenario_id)) practiced++;
  const playbook: PlaybookEvidence = {
    asOf,
    companyName: shown.companyName || org.name,
    rows: summaryRows(shown),
    topics: coveredTopics(shown),
    practiced,
    statement: practiced ? practicedStatement({ ...shown, companyName: shown.companyName || org.name }) : "",
    changedSince: to !== null && !sameRows(then, now),
  };

  const list = [...people.values()].map(({ done, ...p }) => ({
    ...p,
    shifts: [...p.shifts],
    shiftDecisions: [...p.shiftDecisions].map(([shift, decisions]) => ({ shift, decisions })),
    minutes: [...done.values()].reduce((a, b) => a + b, 0),
  }));
  const def = packageDef(program.package);
  return {
    org: { id: org.id, name: org.name },
    partner: { name: partner?.name ?? null, brand },
    generatedAt: Date.now(),
    period: { from, to },
    totals: {
      people: list.length,
      trained: list.filter((p) => p.shifts.length > 0).length,
      decisions: list.reduce((n, p) => n + p.decisions, 0),
      correct: list.reduce((n, p) => n + p.correct, 0),
      shiftsCompleted: list.reduce((n, p) => n + p.shifts.length, 0),
      minutesCompleted: list.reduce((n, p) => n + p.minutes, 0),
      drills,
    },
    program: {
      package: program.package,
      name: def.name,
      minutesPerPerson: { game: programMinutes(program), course: programMinutes(program, "course") },
      shifts: program.shifts,
      extras: { newHire: program.extras.newHire, drills: program.extras.drills },
    },
    phishing: phishingEvidence(program.package, scen),
    people: list,
    scenarios: [...scen.entries()].map(([id, v]) => ({ id, label: LABELS.get(id) ?? id, ...v })).sort((x, y) => x.label.localeCompare(y.label)),
    controls: [...ctrl.values()]
      .map((c) => ({ framework: c.framework, control: c.control, decisions: c.decisions, people: c.people.size }))
      .sort((x, y) => x.framework.localeCompare(y.framework) || x.control.localeCompare(y.control, undefined, { numeric: true })),
    playbook,
  };
}

/**
 * The decision log as CSV, for the portal export and the API. The first ten columns are as they always were; the
 * last three say which package the client is on, the minutes a finished shift took, and whether a decision was one of
 * the package's phishing and email-fraud decisions. The last, own_procedure, names the playbook topic (phish,
 * payment, visitor, mfa, usb, it) when the client's own procedure for that decision was in the game at the time.
 */
/** Distinct scenarios decided per person and run ("who|run" -> scenario ids). */
function decisionsPerRun(rows: { who: string; run_id: string; kind: string; scenario_id: string | null }[]) {
  const perRun = new Map<string, Set<string>>();
  for (const r of rows)
    if (r.kind === "decision" && r.scenario_id) {
      const k = `${r.who}|${r.run_id}`;
      perRun.set(k, (perRun.get(k) ?? new Set()).add(r.scenario_id));
    }
  return perRun;
}

export function decisionLogCsv(
  rows: Awaited<ReturnType<typeof import("@/server/db").exportEvents>>,
  pkg: PackageId,
  playbookAt?: (ts: number) => Playbook,
): string {
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const phish = new Set(packageDef(pkg).phishing.map((p) => p.scenario));
  // For each completion: how many decisions the same run holds, so a completion with none stands out.
  const perRun = decisionsPerRun(rows.map((r) => ({ who: r.email, run_id: r.run_id, kind: r.kind, scenario_id: r.scenario_id })));
  const head = ["timestamp", "email", "shift", "kind", "scenario", "choice", "good", "points", "controls", "run", "package", "minutes", "phishing", "decisions_in_run", "own_procedure"];
  const lines = rows.map((r) =>
    [
      new Date(r.ts).toISOString(),
      r.email,
      r.shift,
      r.kind,
      r.scenario_id,
      r.choice_id,
      r.good === null ? "" : r.good ? "yes" : "no",
      r.points,
      r.controls,
      r.run_id,
      pkg,
      r.kind === "shift_complete" ? minutesOf(r.shift, r.xapi) : "",
      r.scenario_id && phish.has(r.scenario_id) ? "yes" : "",
      r.kind === "shift_complete" && r.shift !== "sunday" ? (perRun.get(`${r.email}|${r.run_id}`)?.size ?? 0) : "",
      r.kind === "decision" && r.scenario_id && playbookAt && scenarioLine(playbookAt(r.ts), r.scenario_id) ? TOPIC_OF[r.scenario_id] : "",
    ]
      .map(cell)
      .join(","),
  );
  return [head.join(","), ...lines].join("\n") + "\n";
}
