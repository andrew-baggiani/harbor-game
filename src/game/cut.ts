import {
  EXPRESS_BEATS,
  EXPRESS_ID,
  EXPRESS_NEXT,
  EXPRESS_SCENARIOS,
  EXPRESS_VARIANTS,
} from "@/content/week/packages";

/**
 * Which cut of Monday is playing: the full night, or Monday Express (src/content/week/packages.ts). Express is a
 * selection and routing of Monday's own beats: the same scenes, apps, answers, scoring and control mappings. Set
 * once when the game or the click-through mounts, before the story resets.
 */
export type Cut = "full" | "express";

let cut: Cut = "full";

export function setCut(c: Cut) {
  cut = c;
}

export function currentCut(): Cut {
  return cut;
}

export function isExpress(): boolean {
  return cut === "express";
}

/** The shift id this run completes, and that its decisions are recorded under. */
export function cutShiftId(): string {
  return cut === "express" ? EXPRESS_ID : "monday";
}

/** Auto-save key: an Express run never resumes a full Monday, or the other way round. */
export function cutSaveKey(): string {
  return cut === "express" ? EXPRESS_ID : "monday";
}

/** Is this Monday scenario played in the current cut? */
export function inCut(scenarioId: string): boolean {
  return cut !== "express" || (EXPRESS_SCENARIOS as readonly string[]).includes(scenarioId);
}

/** Is this Monday story beat played in the current cut? */
export function beatInCut(beat: string): boolean {
  return cut !== "express" || (EXPRESS_BEATS as readonly string[]).includes(beat);
}

/** Where the story goes after a beat: Monday's own `next`, or the cut's route past the skipped beats. */
export function cutNext<T extends string>(beat: string, fallback: T): T {
  return cut === "express" ? ((EXPRESS_NEXT[beat] as T | undefined) ?? fallback) : fallback;
}

/** Variant picks the cut pins (the inbox's phish, in Express). */
export function cutVariants(): Record<string, number> {
  return cut === "express" ? EXPRESS_VARIANTS : {};
}
