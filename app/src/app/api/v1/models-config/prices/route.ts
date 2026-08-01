import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { SetPricesRequestSchema } from "@/lib/schemas/models";
import { setModelPrices } from "@/lib/store";

/**
 * POST /api/v1/models-config/prices — what each model costs, per MILLION
 * tokens. Owner-only via ROUTE_PERMISSIONS ("settings:manage"), the same tier
 * as the budget it feeds.
 *
 * Weave ships no vendor price list, deliberately: published prices go stale and
 * a wrong number here is a wrong bill. The Owner types them. A null price is
 * unpriced, and unpriced is FREE — which is how a local Ollama model costs
 * nothing without anything in the code knowing the word "Ollama".
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = SetPricesRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The prices request did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  await setModelPrices(parsed.data);
  return Response.json(parsed.data);
});
