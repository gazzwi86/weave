/**
 * PROV-O ledger slice, read off the append-only `provenance` table.
 *
 * The display members the ledger renders (`when`, `day`, `dayFraction`, prov:used /
 * prov:generated) ride in `payload`, which is where the baseline puts everything that is not
 * one of the chained columns — so this is a jsonb projection, not a join.
 */
import { queryPage, type Page } from "../db/page";
import { getPool, type Executor } from "../db/pool";
import type { Activity, ActivityResponse } from "../schemas/activity";

export interface ActivityFilter {
  agent: string | null;
  type: string | null;
  from: string;
  to: string;
}

// Newest first, matching the feed: the chain runs the direction time does, so the
// ledger's own seq descending IS the feed order. seq is the PK, so the order is total.
const ACTIVITY_SQL = `
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'id', external_id,
    'activity', payload->>'label',
    'type', activity,
    'agent', actor_id,
    'onBehalfOf', payload->>'onBehalfOf',
    'when', payload->>'when',
    'date', payload->>'date',
    'day', (payload->>'day')::int,
    'dayFraction', (payload->>'dayFraction')::numeric,
    'used', payload->'used',
    'generated', payload->'generated',
    'revisionOf', payload->>'revisionOf',
    'plan', payload->>'plan'
  )) AS item
  FROM provenance
  WHERE ($1::text IS NULL OR actor_id = $1)
    AND ($2::text IS NULL OR activity = $2)
    AND payload->>'date' BETWEEN $3 AND $4
  ORDER BY seq DESC`;

const AGENTS_SQL = `
  SELECT COALESCE(jsonb_object_agg(name, jsonb_strip_nulls(jsonb_build_object(
           'initials', initials, 'type', type, 'mcp', CASE WHEN mcp THEN true END
         ))), '{}'::jsonb) AS agents
  FROM prov_agent`;

/** One page of the ledger plus the agent registry it renders names from. */
export async function activityPage(
  filter: ActivityFilter,
  page: Page,
  x: Executor = getPool(),
): Promise<{ slice: ActivityResponse; total: number }> {
  const params = [filter.agent, filter.type, filter.from, filter.to];
  const items = await queryPage<{ item: Activity }>(x, ACTIVITY_SQL, params, page);
  const agents = await x.query<{ agents: ActivityResponse["agents"] }>(AGENTS_SQL);
  return {
    slice: { agents: agents.rows[0].agents, items: items.rows.map((r) => r.item) },
    total: items.total,
  };
}
