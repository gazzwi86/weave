/**
 * Goals, stored raw (node ids, not resolved chips) so the edit drawer can prefill
 * its selects. The drivers beside them on the same page are DERIVED from the graph's
 * constraint nodes by `deriveDrivers` — nothing about a driver is stored.
 */
import { getPool, type Executor } from "../db/pool";
import { deriveDrivers, type DriversResponse, type Goal } from "../schemas/drivers";
import { loadGraph } from "./graph";

const GOALS_SQL = `
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'id', g.id, 'name', g.name, 'measure', g.measure, 'driver', g.driver_node_id
  )) || jsonb_build_object(
    'links', COALESCE((SELECT jsonb_agg(l.node_id ORDER BY l.node_id)
                       FROM goal_link l WHERE l.goal_id = g.id), '[]'::jsonb)
  ) AS goal
  FROM goal g ORDER BY g.id`;

export async function listGoals(x: Executor = getPool()): Promise<Goal[]> {
  const { rows } = await x.query<{ goal: Goal }>(GOALS_SQL);
  return rows.map((r) => r.goal);
}

/** Goals & drivers page: the derived driver cards beside the raw goals. */
export async function driversSlice(x: Executor = getPool()): Promise<DriversResponse> {
  const [graph, goals] = await Promise.all([loadGraph(x), listGoals(x)]);
  return { drivers: deriveDrivers(graph), goals };
}
