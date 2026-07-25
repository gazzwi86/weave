import { withChaos } from "@/lib/chaos";
import { interviewsSlice } from "@/lib/store";

/** GET /api/v1/interviews — requests list + in-progress session + completed results. */
export const GET = withChaos(
  async (): Promise<Response> => Response.json(await interviewsSlice()),
);
