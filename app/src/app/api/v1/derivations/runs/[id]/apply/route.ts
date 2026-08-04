import { sessionActor } from "@/lib/api/handler";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { applyRun } from "@/lib/reason/apply";
import { ApplyRunRequestSchema, type ApplyRunResponse } from "@/lib/schemas/reason";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/derivations/runs/\{id\}/apply — stages the surviving batch of
 * a derivation run as one proposal, one change per axiom (decision 3,
 * §19.7 task 3). `exclude` lets a caller carve out facts in the same call
 * as applying the rest — the drawer's tick boxes already POST
 * `.../exclusions` directly, so this is for callers (MCP's
 * `apply_derivation`) that only get one round-trip.
 */
export const POST = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const raw: unknown = await req.json().catch(() => ({}));
  const parsed = ApplyRunRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The apply request did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const actor = await sessionActor(req);
  const result = await applyRun(id, actor, parsed.data.exclude);
  if (result === null) {
    return problem("notFound", { detail: `No derivation run '${id}'.`, instance });
  }
  const body: ApplyRunResponse = result;
  return Response.json(body, { status: 201 });
});
