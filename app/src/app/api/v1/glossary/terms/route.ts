import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";
import { NewTermSchema, type Term } from "@/lib/schemas/terms";

/**
 * POST /api/v1/glossary/terms — draft a glossary term (demonstrative mutation).
 * Created terms always land `unconfirmed` — a human confirms them later.
 * In-memory only: resets on server restart.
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
  if (db.terms.some((t) => t.term.toLowerCase() === parsed.data.term.toLowerCase())) {
    return problem("conflict", {
      detail: `A term named '${parsed.data.term}' already exists.`,
      instance,
    });
  }
  const term: Term = { ...parsed.data, status: "unconfirmed" };
  db.terms.push(term);
  return Response.json(term, {
    status: 201,
    headers: { Location: `/api/v1/glossary` },
  });
});
