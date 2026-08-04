import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { UpdateCompetencyQuestionSchema } from "@/lib/schemas/competency";
import { deleteQuestion, enforceabilityOf, updateQuestion } from "@/lib/store/competency";

type Ctx = { params: Promise<{ id: string }> };

/**
 * PATCH /api/v1/competency-questions/\{id\} — edit a question's text, SPARQL,
 * expectation or enabled flag (§19.6 G2 addition: questions are editable, not
 * just checks/derivations/vocabulary). Same "saves anyway, flagged inert"
 * verdict as POST — editing a question into unenforceability is not an error.
 */
export const PATCH = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = UpdateCompetencyQuestionSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The competency question edit did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const updated = await updateQuestion(id, parsed.data);
  if (updated === null) {
    return problem("notFound", { detail: `No competency question '${id}'.`, instance });
  }
  return Response.json(await enforceabilityOf(updated));
});

/** DELETE /api/v1/competency-questions/\{id\} — remove a question. */
export const DELETE = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const deleted = await deleteQuestion(id);
  if (!deleted) {
    return problem("notFound", { detail: `No competency question '${id}'.`, instance });
  }
  return new Response(null, { status: 204 });
});
