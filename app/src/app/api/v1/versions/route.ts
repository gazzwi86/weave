import { sessionActor } from "@/lib/api/handler";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { PublishRequestSchema } from "@/lib/schemas/proposals";
import { publishVersion } from "@/lib/store";

/**
 * POST /api/v1/versions — "Review & publish draft": mints the next `model_version`
 * over the live graph (see `lib/store/versions.ts` for why that is publishing, given
 * merges already write straight to `MAIN_GRAPH`). Steward and Owner only (`graph:publish`,
 * docs/standards/rbac-multi-tenancy.md), same rank as merge.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = PublishRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The publish request did not validate — a release note is required.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const version = await publishVersion(parsed.data.releaseNote, await sessionActor(req));
  return Response.json(version, {
    status: 201,
    headers: { Location: `/api/v1/proposals` },
  });
});
