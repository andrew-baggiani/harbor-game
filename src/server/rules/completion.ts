// Pure rules for when a shift's completion counts. No imports, so node's test runner can load it directly.

/** Required scenario ids the run has not decided yet. */
export function missingDecisions(required: readonly string[], decided: Iterable<string>): string[] {
  const have = new Set(decided);
  return required.filter((id) => !have.has(id));
}

export const SORT_DECK = 16;
export const SORT_PASS = 0.8;

/**
 * Sunday's sort: the client sends its answers ({ id, risky }); they are scored against the deck here, the same way the
 * client scores them (right answers over a 16-card deck, pass at 80%). Duplicates and unknown ids don't count.
 */
export function scoreSort(
  answers: unknown,
  deck: readonly { id: string; risky: boolean }[],
): { answered: number; correct: number; passed: boolean } {
  const list = Array.isArray(answers) ? answers.slice(0, 64) : [];
  const byId = new Map(deck.map((d) => [d.id, d.risky]));
  const seen = new Set<string>();
  let correct = 0;
  for (const x of list) {
    if (!x || typeof x !== "object") continue;
    const { id, risky } = x as { id?: unknown; risky?: unknown };
    if (typeof id !== "string" || typeof risky !== "boolean" || seen.has(id) || !byId.has(id)) continue;
    seen.add(id);
    if (byId.get(id) === risky) correct++;
  }
  return { answered: seen.size, correct, passed: seen.size <= SORT_DECK && correct / SORT_DECK >= SORT_PASS };
}
