import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { NewTermSchema, type Term } from "@/lib/schemas/terms";
import { createTerm } from "@/lib/store";

/**
 * POST /api/v1/glossary/terms — draft a glossary term (demonstrative mutation).
 * Created terms always land `unconfirmed` — a human confirms them later.
 * Written to Postgres as SKOS quads, so it survives a restart.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = NewTermSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The term draft did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const term: Term = { ...parsed.data, status: "unconfirmed" };
  const created = await createTerm(term);
  if (created === null) {
    return problem("conflict", {
      detail: `A term named '${parsed.data.term}' already exists.`,
      instance,
    });
  }
  return Response.json(created, {
    status: 201,
    headers: { Location: `/api/v1/glossary` },
  });
});
