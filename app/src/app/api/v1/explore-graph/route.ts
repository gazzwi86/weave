import { db, shaclCounts } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";
import type { ExploreGraphResponse } from "@/lib/schemas/graph";

/** GET /api/v1/explore-graph — the Explore canvas slice: full graph + KPI stats. */
export const GET = withChaos((): Response => {
  const body: ExploreGraphResponse = {
    ...db.graph,
    stats: {
      // ponytail: counts are array.length over the full in-memory graph — cheap
      // only because everything fits in memory. Against a paginated real store
      // this becomes a separate COUNT(*) from the paginated rows rendered, i.e.
      // the "no denormalised counts" rule's own forbidden second source of
      // truth. Needs a decided always-derive-vs-materialised strategy before
      // the store swap (see .SPEC.md remediation-council: derived-numbers-at-scale).
      entities: db.graph.nodes.length,
      relations: db.graph.edges.length,
      ...shaclCounts(),
    },
  };
  return Response.json(body);
});
