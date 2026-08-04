import { sessionActor } from "@/lib/api/handler";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import type { CompetencyQuestionsResponse } from "@/lib/schemas/competency";
import { NewCompetencyQuestionSchema } from "@/lib/schemas/competency";
import {
  createQuestion,
  enforceabilityOf,
  listWithEnforceability,
} from "@/lib/store/competency";

/**
 * GET /api/v1/competency-questions — every saved question plus whether it can
 * run at all right now (§19.6 task 4, G2 addition). Reads are ungated
 * (ROUTE_PERMISSIONS, src/lib/auth/access.ts).
 */
export const GET = withChaos(async (): Promise<Response> => {
  const body: CompetencyQuestionsResponse = { questions: await listWithEnforceability() };
  return Response.json(body);
});

/**
 * POST /api/v1/competency-questions — hand-author a competency question. What
 * cannot be enforced against the current model saves anyway, flagged inert
 * (never blocked) — the response's `enforceable`/`inertReason` carries the
 * server's verdict so the drawer can say which term is missing. Gated
 * `graph:stage`: a saved question is staged model content like anything else.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const actor = await sessionActor(req);
  const raw: unknown = await req.json().catch(() => null);
  const parsed = NewCompetencyQuestionSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The competency question did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const created = await createQuestion(parsed.data, actor);
  const withVerdict = await enforceabilityOf(created);
  return Response.json(withVerdict, {
    status: 201,
    headers: { Location: `/api/v1/competency-questions` },
  });
});
