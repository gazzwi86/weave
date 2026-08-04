import { problem } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { MonotonicityError, assertMonotonic } from "@/lib/reason/monotonic";
import { getRunWithFacts, ruleBodies } from "@/lib/reason/store";
import { renderClaimSentence } from "@/lib/store/readability";

type Ctx = { params: Promise<{ id: string }> };

/** `assertMonotonic` (monotonic.ts's save-time gate) re-run over a rule's
 *  stored body for display, not enforcement — §7.2's "why it terminates":
 *  a derivation rule may only add facts. Pure, so it is unit-tested
 *  directly rather than only through the route. */
export function ruleVerdict(sparql: string | undefined): {
  monotonic: boolean;
  monotonicDetail: string | null;
} {
  if (sparql === undefined) {
    return {
      monotonic: false,
      monotonicDetail: "no sh:rule/sh:construct body in the policy store",
    };
  }
  try {
    assertMonotonic(sparql);
    return { monotonic: true, monotonicDetail: null };
  } catch (err) {
    return {
      monotonic: false,
      monotonicDetail: err instanceof MonotonicityError ? err.message : String(err),
    };
  }
}

/**
 * GET /api/v1/derivations/runs/\{id\} — one run's status plus every
 * `derived_fact` row it produced, each carrying a rendered plain-English
 * `sentence` (readability.ts's `renderClaimSentence`) and — once per
 * distinct axiom in the run — a monotonicity verdict (axioms-and-reasoner.md
 * §19.6, decision 3's "the card also carries the monotonicity verdict").
 * Ungated, same as GET .../runs.
 */
export const GET = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const detail = await getRunWithFacts(id);
  if (detail === null) {
    return problem("notFound", { detail: `No derivation run '${id}'.`, instance });
  }
  const bodies = await ruleBodies();
  const verdicts = new Map(
    [...new Set(detail.facts.map((f) => f.axiomIri))].map((axiomIri) => [
      axiomIri,
      ruleVerdict(bodies.get(axiomIri)),
    ]),
  );
  const facts = await Promise.all(
    detail.facts.map(async (fact) => ({
      ...fact,
      sentence: await renderClaimSentence({ s: fact.s, p: fact.p, o: fact.o }),
      // verdicts was built from this same fact list's axiomIris, so the
      // lookup always hits; the fallback is only a type-level guard.
      ...(verdicts.get(fact.axiomIri) ?? ruleVerdict(undefined)),
    })),
  );
  return Response.json({ ...detail, facts });
});
