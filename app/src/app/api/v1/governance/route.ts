import { db, shaclCounts } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";
import type { GovernanceResponse } from "@/lib/schemas/governance";

/** GET /api/v1/governance — Governance page slice (Documents / Statements / Rules). */
export const GET = withChaos((): Response => {
  const body: GovernanceResponse = {
    ...db.governance,
    stats: { shapes: db.governance.rules.length, ...shaclCounts() },
  };
  return Response.json(body);
});
