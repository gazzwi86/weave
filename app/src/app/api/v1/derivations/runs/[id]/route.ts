import { problem } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { getRunWithFacts } from "@/lib/reason/store";

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/derivations/runs/\{id\} — one run's status plus every
 * `derived_fact` row it produced. Ungated, same as GET .../runs.
 */
export const GET = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const detail = await getRunWithFacts(id);
  if (detail === null) {
    return problem("notFound", { detail: `No derivation run '${id}'.`, instance });
  }
  return Response.json(detail);
});
