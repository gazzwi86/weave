import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { getPool } from "@/lib/db/pool";
import { actOnClaim } from "@/lib/interviews/engine";
import { ClaimActionSchema } from "@/lib/schemas/interviews";

type Ctx = { params: Promise<{ id: string; claimId: string }> };

/**
 * POST /api/v1/interviews/sessions/\{id\}/claims/\{claimId\} — confirm or reject one
 * checkpoint claim card. ABSOLUTE RULE: confirming never writes graph quads
 * directly — it stages a `proposal_change` on the session's own proposal (created
 * lazily here on the FIRST confirmation) for a human steward to review, exactly the
 * same as every other write path in this app. See engine.ts's `actOnClaim` for the
 * auto-reject case (an undefined kind/connector never reaches the proposal).
 */
export const POST = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id, claimId } = await ctx.params;

  const raw: unknown = await req.json().catch(() => null);
  const parsed = ClaimActionSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The claim action did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }

  const result = await actOnClaim(getPool(), id, claimId, parsed.data);
  if (result === null) {
    return problem("notFound", {
      detail: `No pending claim '${claimId}' on interview session '${id}'.`,
      instance,
    });
  }
  return Response.json(result);
});
