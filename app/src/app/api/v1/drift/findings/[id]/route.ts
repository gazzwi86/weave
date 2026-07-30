import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { PatchDriftFindingSchema } from "@/lib/schemas/drift";
import { dismissFinding } from "@/lib/drift/store";

type Ctx = { params: Promise<{ id: string }> };

/**
 * PATCH /api/v1/drift/findings/\{id\} — dismiss a finding. Dismissing is the only
 * write this surface allows: nothing here ever changes the graph (§4 — nothing
 * auto-merges). Gated on `governance:shape` (see .notes-drift.md).
 */
export const PATCH = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = PatchDriftFindingSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The dismiss request did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const finding = await dismissFinding(id);
  if (!finding) {
    return problem("notFound", { detail: `No drift finding '${id}'.`, instance });
  }
  return Response.json(finding);
});
