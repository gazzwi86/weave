import { withChaos } from "@/lib/chaos";
import { exploreSlice } from "@/lib/store";

/** GET /api/v1/explore-graph — the Explore canvas slice: full graph + KPI stats. */
export const GET = withChaos(
  async (): Promise<Response> => Response.json(await exploreSlice()),
);
