import goalsJson from "@/data/goals.json";
import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";
import type { DriversResponse } from "@/lib/schemas/drivers";
import { GoalSchema, deriveDrivers } from "@/lib/schemas/drivers";
import { z } from "zod";

/** Goals live in their own JSON (store.ts owns the graph, not this slice). */
const goals = z.array(GoalSchema).parse(goalsJson);

/**
 * GET /api/v1/drivers — Goals & drivers slice. Drivers are derived from the
 * graph's `constraint` nodes and their edges (see deriveDrivers); goals are
 * served raw (node ids) so the edit drawer can prefill. Chip colors + the
 * form's entity option groups come from the graph slice the container fetches.
 */
export const GET = withChaos((): Response => {
  const body: DriversResponse = { drivers: deriveDrivers(db.graph), goals };
  return Response.json(body);
});
