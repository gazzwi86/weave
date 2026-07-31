import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { NewTypeSchema } from "@/lib/schemas/types";
import { createType } from "@/lib/store";

/**
 * POST /api/v1/types — create a custom type (a `kind`). Mirrors
 * POST /api/v1/glossary/terms: a natural-key uniqueness check (the derived id, not
 * an Idempotency-Key — same reasoning as `createTerm`/merge, .SPEC.md §8) and a 409
 * when it clashes with a built-in or an already-created custom type.
 *
 * Steward-and-Owner only (`governance:shape`, src/lib/auth/access.ts) — enforced by
 * `withChaos` before this handler runs.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = NewTypeSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The type draft did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const created = await createType(parsed.data);
  if (created === null) {
    return problem("conflict", {
      detail: `A type named '${parsed.data.label}' already exists.`,
      instance,
    });
  }
  return Response.json(created, { status: 201, headers: { Location: `/api/v1/types` } });
});
