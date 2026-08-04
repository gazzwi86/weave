import { problem } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { retireRule } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

/**
 * DELETE /api/v1/governance/rule/\{id\} — "Retire" a shape: removes the `axiom`
 * row and its RDF quads, and invalidates the SHACL cache (governance.ts's
 * `retireRule`). Any statement citing it as its enforcing shape falls back to
 * "recorded only" (`gov_statement.axiom_iri ON DELETE SET NULL`,
 * migrations/0024_axioms.sql). Steward-and-Owner only.
 */
export const DELETE = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const { id } = await ctx.params;
  const retired = await retireRule(id);
  if (!retired) {
    return problem("notFound", {
      detail: `No rule with id '${id}'.`,
      instance: new URL(req.url).pathname,
    });
  }
  return new Response(null, { status: 204 });
});
