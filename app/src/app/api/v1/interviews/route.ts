import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";
import type { InterviewsResponse } from "@/lib/schemas/interviews";

/** GET /api/v1/interviews — requests list + in-progress session + completed results. */
export const GET = withChaos((): Response => {
  const body: InterviewsResponse = db.interviews;
  return Response.json(body);
});
