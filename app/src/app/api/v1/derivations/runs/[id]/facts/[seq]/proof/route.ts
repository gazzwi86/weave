import { problem } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { proofTree } from "@/lib/reason/justify";
import { OWL_RL_RULES } from "@/lib/reason/owlrl";
import { renderProof } from "@/lib/reason/proofView";
import { getRunWithFacts, loadRules, type DerivedFactRow } from "@/lib/reason/store";
import type { ProofResponse } from "@/lib/schemas/reason";

type Ctx = { params: Promise<{ id: string; seq: string }> };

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
  const allRules = [...OWL_RL_RULES, ...rules];
  const byIri = new Map(allRules.map((r) => [r.iri, r]));
  const labels = new Map(allRules.map((r) => [r.iri, r.label]));
  const root = proofTree(target, run.facts, byIri);
  const body: ProofResponse = {
    proof: await renderProof(root, labels),
    ...(root.partial === true ? { partial: true } : {}),
  };
  return Response.json(body);
});
