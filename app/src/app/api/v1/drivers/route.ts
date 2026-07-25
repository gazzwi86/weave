import { withChaos } from "@/lib/chaos";
import { driversSlice } from "@/lib/store";

/**
 * GET /api/v1/drivers — Goals & drivers slice. Drivers are derived from the
 * graph's `constraint` nodes and their edges (see deriveDrivers); goals are
 * served raw (node ids) so the edit drawer can prefill. Chip colors + the
 * form's entity option groups come from the graph slice the container fetches.
 */
export const GET = withChaos(
  async (): Promise<Response> => Response.json(await driversSlice()),
);
