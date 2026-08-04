import { problem } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { proofTree, type ProofNode } from "@/lib/reason/justify";
import { getRunWithFacts, loadRules, type DerivedFactRow } from "@/lib/reason/store";
import type { ProofNodeView, ProofResponse } from "@/lib/schemas/reason";
import { renderClaimSentence } from "@/lib/store/readability";

type Ctx = { params: Promise<{ id: string; seq: string }> };

async function renderNode(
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
    children.push(await renderNode(child, labels));
  }
  return {
    sentence,
    axiomIri: node.axiomIri,
    axiomLabel: node.axiomIri === null ? null : (labels.get(node.axiomIri) ?? null),
    children,
  };
}

/**
 * GET /api/v1/derivations/runs/\{id\}/facts/\{seq\}/proof — the Why? panel's
 * data (§7.4, §19.7 task 5). Rebuilds the proof tree from `derived_fact`'s
 * pinned `premises` JSONB (never flattened/renamed — warning 2) and renders
 * each node through the same `renderClaimSentence` every claim card uses:
 * no separate, drifting vocabulary for "why". Ungated — reading a
 * derivation's own justification is not a write.
 */
export const GET = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id, seq } = await ctx.params;
  const seqNum = Number(seq);
  const run = await getRunWithFacts(id);
  if (run === null) {
    return problem("notFound", { detail: `No derivation run '${id}'.`, instance });
  }
  const target: DerivedFactRow | undefined = run.facts.find((f) => f.seq === seqNum);
  if (target === undefined) {
    return problem("notFound", {
      detail: `No fact #${seq} in derivation run '${id}'.`,
      instance,
    });
  }
  const { rules } = await loadRules();
  const byIri = new Map(rules.map((r) => [r.iri, r]));
  const labels = new Map(rules.map((r) => [r.iri, r.label]));
  const root = proofTree(target, run.facts, byIri);
  const body: ProofResponse = {
    proof: await renderNode(root, labels),
    ...(root.partial === true ? { partial: true } : {}),
  };
  return Response.json(body);
});
