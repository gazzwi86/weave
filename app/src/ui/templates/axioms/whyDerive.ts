import type { ProofNodeView } from "@/lib/schemas/reason";

/**
 * whyDerive — pure derivations for the Why? drawer (Phase 4 task 6,
 * .claude/plans/axioms-and-reasoner.md §19.7). `proofTree` (justify.ts) and
 * the proof route (§19.7 task 5) already rebuild the WHOLE proof tree in one
 * GET — there is no per-node fetch to wire, so "a derived premise opens its
 * own proof" is satisfied by the tree already being nested: `flattenProof`
 * walks it once into an indented list, a derived node's own premises shown
 * as the rows immediately below it.
 *
 * The sentence template is fixed and mechanical, never free AI prose (§7.4,
 * repo warning): fact sentence, then `because the rule "rule title" fired on:`,
 * then the premise sentences — for a derived row, built from
 * `renderClaimSentence` output the route already attached to every node —
 * nothing here paraphrases a claim, it only joins sentences the server
 * already rendered.
 */

export interface ProofRow {
  depth: number;
  sentence: string;
  derived: boolean; // false = asserted leaf
  axiomLabel: string | null;
}

const NO_PREMISES = "(no premises recorded)";

/** One derived node's fixed sentence: "<fact> because the rule "<title>"
 *  fired on: <premises>". An asserted leaf (`axiomIri === null`) renders as
 *  its own plain sentence — there is nothing it fired on. */
function composedSentence(node: ProofNodeView): string {
  if (node.axiomIri === null) return node.sentence;
  const premises =
    node.children.length === 0
      ? NO_PREMISES
      : node.children.map((c) => c.sentence).join("; ");
  const title = node.axiomLabel ?? node.axiomIri;
  return `${node.sentence} because the rule "${title}" fired on: ${premises}`;
}

/** Preorder flatten for indented rendering. Plain recursion — the tree is
 *  finite and acyclic by construction (§7.4), so no visited set (warning 3
 *  of the phase guide, kept true here too). */
export function flattenProof(root: ProofNodeView): ProofRow[] {
  const rows: ProofRow[] = [];
  const walk = (node: ProofNodeView, depth: number): void => {
    rows.push({
      depth,
      sentence: composedSentence(node),
      derived: node.axiomIri !== null,
      axiomLabel: node.axiomLabel,
    });
    for (const child of node.children) walk(child, depth + 1);
  };
  walk(root, 0);
  return rows;
}
