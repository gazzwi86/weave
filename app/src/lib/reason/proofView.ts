/**
 * Renders a `justify.ts` `ProofNode` into the wire-shaped `ProofNodeView`
 * (schemas/reason.ts) through the same `renderClaimSentence` every claim
 * card uses — no separate, drifting vocabulary for "why". Shared by the
 * proof route (§19.6 task 5) and the `explain_fact` MCP tool (§19.7 task 7)
 * so there is exactly one renderer, not two that can drift apart (THE LAW).
 */
import type { ProofNode } from "./justify";
import type { ProofNodeView } from "../schemas/reason";
import { renderClaimSentence } from "../store/readability";

export async function renderProof(
  node: ProofNode,
  labels: Map<string, string>,
): Promise<ProofNodeView> {
  const sentence = await renderClaimSentence({
    s: node.fact.s,
    p: node.fact.p,
    o: node.fact.o.value,
  });
  const children: ProofNodeView[] = [];
  // Sequential, not Promise.all: justify.ts documents the tree as acyclic by
  // construction (iteration N only cites iterations below N) — there is
  // nothing to guard against by parallelising, and a plain loop keeps the
  // walk as simple to read as the tree it walks (warning 3: no visited set).
  for (const child of node.children) {
    children.push(await renderProof(child, labels));
  }
  return {
    sentence,
    axiomIri: node.axiomIri,
    axiomLabel: node.axiomIri === null ? null : (labels.get(node.axiomIri) ?? null),
    staleRule: node.staleRule,
    children,
  };
}
