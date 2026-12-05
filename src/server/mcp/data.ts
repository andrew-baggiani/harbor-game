// McpData for one API key: the REST API's data layer (src/server/api/data.ts, src/server/evidence.ts), bound to the
// key's owner. Every method that takes client ids narrows them to the ones this owner owns first (same SQL rule as
// /api/v1: orgs.partner_id for an MSP key, orgs.id for an organization key), and the portal functions it reuses get
// the key's own access context, so their permission checks run too.
import type { D1Database } from "@/server/env";
import { hiderFor, type AuthedKey } from "@/server/api/store";
import { hideRows } from "@/server/api/pseudonym";
import { clientSummaries, iso, keyAccess, ownedOrg, ownedOrgIds, peopleOf, progressOf, totalLearners, usageOf } from "@/server/api/data";
import { evidencePack } from "@/server/evidence";
import { choiceOf } from "@/game/scenarios";
import { weekChoiceOf, weekScenarioName } from "@/content/week";
import { SCENARIOS } from "@/content/scenarioNames";
import { MAX_CLIENTS, type ChoiceInfo, type ClientRef, type DecisionCount, type McpData, type RiskyDecision } from "@/server/mcp/tools";

const MONDAY_NAMES = new Map(SCENARIOS.map((s) => [s.id, `Monday: ${s.name}`]));
const fill = (s: string) => s.replace(/\{\{COMPANY\}\}/g, "Company").replace(/\{\{[A-Z_]+\}\}/g, "…");

/** Scenario, skill and choice label for a recorded choice id, from the same content the server scores with. */
export function describeChoice(choiceId: string): ChoiceInfo | null {
  const mon = choiceOf(choiceId);
  if (mon) return { scenario: MONDAY_NAMES.get(mon.scenario.id) ?? mon.scenario.id, skill: mon.scenario.skill, choice: fill(mon.choice.label), ok: !!mon.choice.ok };
  const wk = weekChoiceOf(choiceId);
  if (wk) return { scenario: weekScenarioName(wk.scenario.id) ?? wk.scenario.id, skill: wk.scenario.skill, choice: fill(wk.choice.label), ok: !!wk.choice.ok };
  return null;
}

const IN = (n: number) => Array(n).fill("?").join(", ");
const CHUNK = 90; // D1 allows 100 bound values per statement.

export function mcpData(db: D1Database, key: AuthedKey, origin: string): McpData {
  const owner = key.owner;
  const access = keyAccess(owner, key.id);
  const ownerCol = owner.kind === "partner" ? "partner_id" : "id";
  // "Hide names": learner names and emails become this credential's pseudonyms before any tool sees them.
  const hider = hiderFor(key);

  /** The subset of ids this key's owner owns, in the order given. */
  async function owned(ids: string[]): Promise<string[]> {
    const clean = [...new Set(ids.filter((i) => /^[A-Za-z0-9_]{1,80}$/.test(i)))];
    const ok = new Set<string>();
    for (let i = 0; i < clean.length; i += CHUNK) {
      const part = clean.slice(i, i + CHUNK);
      const { results } = await db.prepare(`SELECT id FROM orgs WHERE ${ownerCol} = ? AND id IN (${IN(part.length)})`).bind(owner.id, ...part).all<{ id: string }>();
      for (const r of results) ok.add(r.id);
    }
    return clean.filter((i) => ok.has(i));
  }
  async function mustOwn(id: string) {
    const org = await ownedOrg(db, owner, id);
    if (!org) throw new Error("not owned");
    return org;
  }
  let clientsCache: ClientRef[] | null = null;

  return {
    owner,
    origin,
    clientIdsPage: (after, limit) => ownedOrgIds(db, owner, after, limit),
    async clients() {
      clientsCache ??= (
        await db.prepare(`SELECT id, name, domain FROM orgs WHERE ${ownerCol} = ? ORDER BY id LIMIT ?`).bind(owner.id, MAX_CLIENTS).all<ClientRef>()
      ).results;
      return clientsCache;
    },
    async findClient(id) {
      const o = await ownedOrg(db, owner, id);
      return o ? { id: o.id, name: o.name, domain: o.domain } : null;
    },
    async summaries(ids) {
      return clientSummaries(db, await owned(ids));
    },
    async people(id) {
      await mustOwn(id);
      return hideRows(hider, (await peopleOf(db, access, id)).people);
    },
    async progress(id) {
      await mustOwn(id);
      const { people, program } = await peopleOf(db, access, id);
      const p = progressOf(people, program);
      return { learners: p.learners, completed: p.completed, shifts: p.shifts, pace: program.pace };
    },
    async evidence(id) {
      await mustOwn(id);
      const pack = await evidencePack(db, access, id);
      return {
        generated_at: iso(pack.generatedAt),
        period: { from: iso(pack.period.from), to: iso(pack.period.to) },
        totals: { people: pack.totals.people, trained: pack.totals.trained, decisions: pack.totals.decisions, correct: pack.totals.correct, shifts_completed: pack.totals.shiftsCompleted },
        scenarios: pack.scenarios.length,
        controls: pack.controls,
      };
    },
    async usage(ids) {
      return (await usageOf(db, await owned(ids))).map((u) => ({ client_id: u.client_id, name: u.name, active_learners: u.active_learners, started_learners: u.started_learners }));
    },
    usageTotals: () => totalLearners(db, owner),
    async decisionCounts(ids, since) {
      const mine = await owned(ids);
      const out: DecisionCount[] = [];
      for (let i = 0; i < mine.length; i += CHUNK) {
        const part = mine.slice(i, i + CHUNK);
        const { results } = await db
          .prepare(
            `SELECT org_id AS client_id, choice_id, scenario_id, COALESCE(good, 0) AS good, COUNT(*) AS n FROM events
              WHERE kind = 'decision' AND ts >= ? AND org_id IN (${IN(part.length)}) GROUP BY org_id, choice_id, scenario_id, good`,
          )
          .bind(since, ...part)
          .all<DecisionCount>();
        out.push(...results);
      }
      return out;
    },
    async riskyDecisions(ids, since, cap) {
      const mine = await owned(ids);
      const out: RiskyDecision[] = [];
      for (let i = 0; i < mine.length && out.length < cap; i += CHUNK) {
        const part = mine.slice(i, i + CHUNK);
        const { results } = await db
          .prepare(
            `SELECT e.org_id AS client_id, e.user_id, u.email,
                    (SELECT m.display_name FROM memberships m WHERE m.user_id = e.user_id AND m.org_id = e.org_id ORDER BY m.role = 'learner' DESC LIMIT 1) AS name,
                    e.choice_id, e.scenario_id, e.controls, e.ts
               FROM events e JOIN users u ON u.id = e.user_id
              WHERE e.kind = 'decision' AND e.good = 0 AND e.ts >= ? AND e.org_id IN (${IN(part.length)})
              ORDER BY e.ts DESC LIMIT ?`,
          )
          .bind(since, ...part, cap - out.length)
          .all<RiskyDecision>();
        out.push(...(await hideRows(hider, results.map((r) => ({ ...r, name: r.name?.trim() || null })))));
      }
      return out;
    },
    describeChoice,
  };
}
