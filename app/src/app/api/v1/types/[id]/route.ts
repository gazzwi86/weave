import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { ExtendTypeSchema } from "@/lib/schemas/types";
import { extendType } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

/**
 * PATCH /api/v1/types/\{id\} — "extend": attach custom properties to an existing
 * type, built-in or custom (the register's per-row "+ property" affordance).
 *
 * No Idempotency-Key: `addQuads`' `ON CONFLICT DO NOTHING` already makes a repeated
 * property triple a no-op, the same natural idempotency `createTerm` relies on.
 *
 * Steward-and-Owner only (`governance:shape`) — same tier as creating a type, since
 * extending is the same TBox-mutating act at a smaller grain.
 */
export const PATCH = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = ExtendTypeSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The property draft did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const extended = await extendType(id, parsed.data);
  if (extended === null) {
    return problem("notFound", { detail: `No type with id '${id}'.`, instance });
  }
  return Response.json(extended);
});
