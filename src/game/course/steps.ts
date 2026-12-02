import { SHIFTS, shiftById } from "@/content/week";
import { SCREENS } from "@/content/week/screens";
import { falloutLine, promptLine } from "@/content/week/voices";
import { SETS } from "@/game/weekplay/sets";
import type { BeatScreens } from "@/game/apps/types";
import type { CheckItem } from "@/game/scenarios";
import type { VoiceKind } from "@/game/story";

// The click-through course: the same decisions, screens, voices, choices and records as the game, without the 3D
// walk. A shift becomes a list of steps. Monday runs its own interactive apps instead (MondayCourse.tsx).

export type Line = { id: string; text: string; kind: VoiceKind; who: string };
export type Outcome = { who: string; text: string; flip?: boolean; line: Line | null };
export type StepChoice = { id: string; label: string; score: number; debrief: string; outcomes: Outcome[] };
export type Step = {
  id: string;
  /** Where you are: "Floor 14 · Your desk". */
  place: string;
  who: string;
  role: string;
  text: string;
  line: Line | null;
  screens: BeatScreens | null;
  /** A photo of the thing in your hand (a badge, a sticker), when there's no app screen. */
  image: { a: string; b: string } | null;
  choices: StepChoice[];
};
export type Course = { id: string; day: string; title: string; intro: string; steps: Step[]; check: CheckItem[]; pass: number };

const PLACE: Record<string, string> = { floor: "Floor 14", lobby: "The lobby", cafe: "A cafe", home: "Home", helpdesk: "The service desk", server: "The server room" };

export function weekCourse(id: string): Course | null {
  const shift = shiftById(id);
  if (!shift) return null;
  return {
    id,
    day: shift.day,
    title: shift.title,
    intro: shift.intro,
    pass: 0.8,
    check: shift.check,
    steps: shift.beats.map((b) => {
      const sc = b.scenario;
      const spot = SETS[b.set]?.spots[b.spot];
      const prop = b.prop;
      const screens = SCREENS[sc.id] ?? null;
      return {
        id: sc.id,
        place: [PLACE[b.set] ?? b.set, spot?.label].filter(Boolean).join(" · "),
        who: sc.prompt.who,
        role: sc.prompt.role,
        text: sc.prompt.text,
        line: promptLine(b),
        screens,
        image: !screens && prop?.a ? { a: `/assets/textures/${prop.a}`, b: `/assets/textures/${prop.b ?? prop.a}` } : null,
        choices: sc.choices.map((c) => ({
          id: c.id,
          label: c.label,
          score: c.score,
          debrief: c.debrief,
          outcomes: (b.timeline?.[c.id] ?? []).map((s, i) => ({ who: s.who, text: s.text, flip: s.flip, line: falloutLine(c.id, i, s.who, s.text, b) })),
        })),
      };
    }),
  };
}

export function courseFor(id: string): Course | null {
  return weekCourse(id);
}

/** Every shift the course can run, for the week page. */
export const COURSE_IDS = ["monday", ...SHIFTS.map((s) => s.id)];
