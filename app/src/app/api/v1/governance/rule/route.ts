import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { ShaclError } from "@/lib/shacl";
import { NewRuleSchema } from "@/lib/schemas/governance";
import { commitRule } from "@/lib/store";

/**
 * POST /api/v1/governance/rule — the rule drawer's "Commit rule": writes the shape
 * as SHACL RDF into `urn:weave:policy:*` and an `axiom` row, the same stored
 * representation `lib/shacl` reads to validate (governance.ts's `commitRule`).
 * Steward-and-Owner only (`governance:shape`,
 * src/lib/auth/access.ts) — the same seat the AI draft already costs.
 *
 * `id` is the natural key: committing an id already in the store overwrites it in
 * place, so this one route is both "New rule" and "Edit shape".
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = NewRuleSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The rule did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  try {
    const rule = await commitRule(parsed.data);
    return Response.json(rule, {
      status: 201,
      headers: { Location: "/api/v1/governance" },
    });
  } catch (e) {
    if (e instanceof ShaclError) {
      return problem("validationFailed", { detail: e.message, instance });
    }
    throw e;
  }
});
