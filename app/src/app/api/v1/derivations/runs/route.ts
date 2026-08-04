import { sessionActor } from "@/lib/api/handler";
import { withChaos } from "@/lib/chaos";
import type {
  DerivationRunEnqueued,
  DerivationRunsResponse,
  StartDerivationRun,
} from "@/lib/schemas/reason";
import { MAIN_GRAPH } from "@/lib/store/triples";
import { startDerivationRun } from "@/lib/reason/run";
import { listRuns } from "@/lib/reason/store";

/**
 * POST /api/v1/derivations/runs — enqueues a `reason.run` job over `graph`
 * (default the main graph) and returns the run id immediately; the job
 * persists derived facts as it goes (src/lib/reason/job.ts, run.ts). Gated on
 * `graph:stage` via ROUTE_PERMISSIONS — running a derivation writes
 * `derived_fact` rows and, for a main-graph run, `urn:weave:graph:derived`
 * quads, the same cost as staging a proposal.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const actor = await sessionActor(req);
  const raw: unknown = await req.json().catch(() => ({}));
  const parsed = raw as StartDerivationRun;
  const graph = typeof parsed.graph === "string" ? parsed.graph : MAIN_GRAPH;
  const runId = await startDerivationRun(graph, actor);
  const body: DerivationRunEnqueued = { id: runId };
  return Response.json(body, { status: 202 });
});

/** GET /api/v1/derivations/runs — recent runs, most recent first. */
export const GET = withChaos(async (): Promise<Response> => {
  const body: DerivationRunsResponse = { runs: await listRuns() };
  return Response.json(body);
});
