import type { CqResult } from "@/lib/schemas/competency";

/**
 * questionsDerive — pure derivations for the Questions tab (Phase 3b task 4,
 * .claude/plans/axioms-and-reasoner.md §19.6/§16.2). The score, "answers N of M",
 * is the largest number on the tab: this is where the product answers "is my
 * model finished?".
 */

/** `{ passed, total }` over the last run's results — the headline number. */
export function answeredScore(results: readonly CqResult[]): {
  passed: number;
  total: number;
} {
  return { passed: results.filter((r) => r.passed).length, total: results.length };
}

/** Failing rows first (inert before "ran and found nothing", both before a
 *  pass), each group alphabetical by question — a fixed, readable order that
 *  never reshuffles just because two runs answered the same rows differently. */
export function failuresFirst(results: readonly CqResult[]): CqResult[] {
  const rank = (r: CqResult): number => {
    if (r.passed) return 2;
    return r.inert ? 0 : 1;
  };
  return [...results].sort((a, b) => {
    const byRank = rank(a) - rank(b);
    return byRank !== 0 ? byRank : a.question.localeCompare(b.question);
  });
}
