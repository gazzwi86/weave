import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";
import type { ProposalsResponse } from "@/lib/schemas/proposals";

/** GET /api/v1/proposals — Versions & changes page slice. */
export const GET = withChaos((): Response => {
  const body: ProposalsResponse = {
    currentVersion: db.graph.currentVersion,
    versions: db.graph.versions,
    proposals: db.proposals.proposals,
    tripleDiffs: db.proposals.tripleDiffs,
  };
  return Response.json(body);
});
