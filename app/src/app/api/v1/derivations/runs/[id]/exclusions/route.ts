import { sessionActor } from "@/lib/api/handler";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { excludeFacts, getRunWithFacts } from "@/lib/reason/store";
import {
  ExcludeFactsRequestSchema,
  type ExcludeFactsResponse,
} from "@/lib/schemas/reason";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/derivations/runs/\{id\}/exclusions — carve individual
 * conclusions out of a review batch (axioms-and-reasoner.md decision 3,
 * §19.7 task 2). Persisted as `axiom_exception` rows keyed by the
 * conclusion's full term identity, never by the run (warning 4): a later
 * run must not re-propose the same fact. Gated `governance:shape`, same
 * rank as writing a policy.
 */
export const POST = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const run = await getRunWithFacts(id);
  if (run === null) {
    return problem("notFound", { detail: `No derivation run '${id}'.`, instance });
  }
  const raw: unknown = await req.json().catch(() => null);
  const parsed = ExcludeFactsRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The exclusion request did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const actor = await sessionActor(req);
  const excluded = await excludeFacts(id, parsed.data.seqs, actor, parsed.data.reason);
  const body: ExcludeFactsResponse = { excluded };
  return Response.json(body);
});
