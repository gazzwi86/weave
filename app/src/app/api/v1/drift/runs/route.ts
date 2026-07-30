import { sessionActor } from "@/lib/api/handler";
import { withChaos } from "@/lib/chaos";
import { enqueue } from "@/lib/jobs/boss";
import type { DriftRunEnqueued, DriftRunsResponse } from "@/lib/schemas/drift";
import { listRuns, startRun } from "@/lib/drift/store";

/**
 * POST /api/v1/drift/runs — enqueues a `drift.detect` job (Steward-visible, on
 * demand, no cron — §10 P5 decisions) and returns the run id immediately; the
 * job writes findings as it goes (src/lib/drift/job.ts).
 *
 * Gated on `governance:shape` via ROUTE_PERMISSIONS (documented in
 * .notes-drift.md — src/lib/auth/access.ts is outside this surface's ownership).
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const actor = await sessionActor(req);
  const runId = await startRun(actor);
  await enqueue("drift.detect", { runId });
  const body: DriftRunEnqueued = { id: runId };
  return Response.json(body, { status: 202 });
});

/** GET /api/v1/drift/runs — recent runs with their findings, most recent first. */
export const GET = withChaos(async (): Promise<Response> => {
  const body: DriftRunsResponse = { runs: await listRuns() };
  return Response.json(body);
});
