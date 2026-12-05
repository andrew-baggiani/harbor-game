import { AGENTS_SHIFT } from "@/content/week/agents";
import { AI_SHIFT } from "@/content/week/ai";
import { FRIDAY, THURSDAY, TUESDAY, WEDNESDAY } from "@/content/week/days";
import { reminderScenarios } from "@/content/week/reminders";
import { TRACKS } from "@/content/week/tracks";
import type { ShiftDef, WeekChoice, WeekScenario } from "@/content/week/types";
import { SATURDAY } from "@/content/week/weekend";
import { SCREENS } from "@/content/week/screens";
import { EXPRESS_ID, NEWHIRE_ID, NEWHIRE_SCENARIOS } from "@/content/week/packages";

/** Every playable shift after Monday, in the order the week runs. Sunday is a 2D sort, not a ShiftDef. */
export const SHIFTS: ShiftDef[] = [TUESDAY, WEDNESDAY, THURSDAY, FRIDAY, SATURDAY, AI_SHIFT, AGENTS_SHIFT, ...TRACKS];

// Monitors, phones and laptops show the decision's app screen (src/content/week/screens.ts), baked to a texture by
// scripts/render-screens.mjs. Badges, paper and stickers keep their photos.
for (const shift of SHIFTS)
  for (const b of shift.beats) {
    const s = SCREENS[b.scenario.id];
    if (!s || !b.prop || !["screen", "phone", "laptop"].includes(b.prop.kind)) continue;
    const id = b.scenario.id;
    b.prop = { kind: b.prop.kind, reveal: b.prop.reveal, a: `ui/${id}-a.webp`, b: `ui/${id}-${s.b ? "b" : "a"}.webp` };
  }

/**
 * The new-hire shift (an add-on for any package): four existing week beats a new starter needs, played in the week's
 * own engine. Same beat objects, so the same scenarios, screens, voices, answers, scoring and control mappings.
 * Its click-through check takes the source shifts' questions on the same skills.
 */
function newHireShift(): ShiftDef {
  const beats = NEWHIRE_SCENARIOS.map((id) => {
    const b = SHIFTS.flatMap((s) => s.beats).find((x) => x.scenario.id === id);
    if (!b) throw new Error(`new-hire beat ${id} missing`);
    return b;
  });
  const skills = beats.map((b) => b.scenario.skill);
  const pool = SHIFTS.flatMap((s) => s.check);
  const check: ShiftDef["check"] = [];
  for (let round = 0; check.length < 5 && round < 4; round++)
    for (const skill of skills) {
      const item = pool.filter((c) => c.skill === skill)[round];
      if (item && check.length < 5 && !check.includes(item)) check.push(item);
    }
  return {
    id: NEWHIRE_ID,
    kind: "day",
    day: "New hire",
    title: "Your first week",
    topics: "Shadow IT · AI tools and company data · reporting · a found badge",
    intro: "Your first week on floor fourteen. Four things every new starter runs into, and what to do about each.",
    audience: "Everyone new, in their first week.",
    beats,
    check,
  };
}
export const NEWHIRE: ShiftDef = newHireShift();

/** Shift ids the server accepts on a completion event. Monday Express is a cut of Monday (src/game/cut.ts). */
export const SHIFT_IDS = ["monday", EXPRESS_ID, ...SHIFTS.map((s) => s.id), NEWHIRE_ID, "sunday", "reminder"] as const;

export function shiftById(id: string): ShiftDef | null {
  if (id === NEWHIRE_ID) return NEWHIRE;
  return SHIFTS.find((s) => s.id === id) ?? null;
}

export const weekScenarios: WeekScenario[] = [...SHIFTS.flatMap((s) => s.beats.map((b) => b.scenario)), ...reminderScenarios];

const byChoice = new Map<string, { scenario: WeekScenario; choice: WeekChoice }>();
for (const scenario of weekScenarios) for (const choice of scenario.choices) byChoice.set(choice.id, { scenario, choice });

export function weekChoiceOf(id: string) {
  return byChoice.get(id) ?? null;
}

/** scenario id → framework control ids, for the coverage page. */
export function weekControls(): Record<string, Record<string, string[]>> {
  return Object.fromEntries(weekScenarios.map((s) => [s.id, s.controls]));
}

export function shiftLabel(id: string): string {
  if (id === "monday") return "Monday";
  if (id === EXPRESS_ID) return "Monday Express";
  if (id === "drill") return "Two-minute drill";
  if (id === "sunday") return "Sunday sort";
  if (id === "reminder") return "Monthly reminder";
  const s = shiftById(id);
  return s ? (s.kind === "track" ? `${s.day} track` : s.day) : id;
}

/** Plain name for a decision in the activity feed, e.g. "Tuesday: accounts payable". */
export function weekScenarioName(id: string | null): string | null {
  if (!id) return null;
  if (id.startsWith("REM-")) return "Monthly reminder";
  const sc = weekScenarios.find((s) => s.id === id);
  if (!sc) return null;
  const shift = shiftById(sc.day);
  return `${shift ? (shift.kind === "track" ? `${shift.day} track` : shift.day) : sc.day}: ${sc.prompt.who.toLowerCase()}`;
}
