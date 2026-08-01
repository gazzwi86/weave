import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { SetTiersRequestSchema } from "@/lib/schemas/models";
import { setModelTiers } from "@/lib/store";

/**
 * POST /api/v1/models-config/tiers — persist the tier pickers. Owner-only via
 * ROUTE_PERMISSIONS ("settings:manage", same tier as the key route). The store
 * refuses a model no connected provider offers — "unknown models halt the run"
 * (models.ts) starts here, not at run time.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = SetTiersRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The tiers request did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const unknown = await setModelTiers(parsed.data);
  if (unknown !== null) {
    return problem("validationFailed", {
      detail: `No connected provider offers '${unknown}' — connect its provider first.`,
      instance,
      errors: [
        {
          path: unknown === parsed.data.high ? "high" : "fast",
          message: "Not an offered model.",
        },
      ],
    });
  }
  return Response.json(parsed.data);
});
