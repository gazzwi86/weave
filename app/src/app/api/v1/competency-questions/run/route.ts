import { withChaos } from "@/lib/chaos";
import type { RunCompetencyQuestionsResponse } from "@/lib/schemas/competency";
import { runQuestions } from "@/lib/store/competency";

/**
 * POST /api/v1/competency-questions/run — runs every enabled question against
 * the main graph and returns the score plus per-question verdicts. A read,
 * not a write: it carries a body-free POST because "run this now" is an
 * action, the same shape as POST /api/v1/derivations/runs. Gated `graph:read`
 * (ROUTE_PERMISSIONS) — running a question costs what reading the graph costs.
 */
export const POST = withChaos(async (): Promise<Response> => {
  const { passed, total, results } = await runQuestions();
  const body: RunCompetencyQuestionsResponse = { passed, total, results };
  return Response.json(body);
});
