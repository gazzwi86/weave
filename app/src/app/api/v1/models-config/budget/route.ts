import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { SetBudgetRequestSchema } from "@/lib/schemas/models";
import { setBudget } from "@/lib/store";

/**
 * POST /api/v1/models-config/budget — persist the budget POLICY (on/off, cap,
 * alert %, hard stop). Owner-only via ROUTE_PERMISSIONS ("settings:manage",
 * same tier as the key and tiers routes).
 *
 * Spend is not in the body and never will be: it is a SUM over the `ai_call`
 * ledger (0022). The schema mirrors `ai_budget`'s CHECKs exactly (a positive
 * cap, an alert percentage inside `(0, 100]`, and a cap required only while
 * budgeting is enabled), so a bad number is a 400 with a field path rather than
 * a Postgres 23514 dressed up as a 500.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = SetBudgetRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The budget request did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  await setBudget(parsed.data);
  return Response.json(parsed.data);
});
