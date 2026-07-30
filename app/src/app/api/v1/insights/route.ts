import { sessionActor } from "@/lib/api/handler";
import { withChaos } from "@/lib/chaos";
import { enqueue } from "@/lib/jobs/boss";
import { latestRun, startRun } from "@/lib/insights/store";
import type { InsightRunEnqueued, InsightsResponse } from "@/lib/schemas/insights";

/**
 * POST /api/v1/insights — enqueues an `insights.suggest` job and returns the run id
 * immediately (src/lib/insights/job.ts writes the cards). On demand, no cron, the
 * same shape as the drift detector.
 *
 * Gated on `graph:stage`: an advisory card is only useful to someone who may act on
 * it, and acting on it means staging a change.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const actor = await sessionActor(req);
  const runId = await startRun(actor);
  await enqueue("insights.suggest", { runId });
  const body: InsightRunEnqueued = { id: runId };
  return Response.json(body, { status: 202 });
});

/**
 * GET /api/v1/insights — the cached latest run with its cards, or `run: null` before
 * the first one. Staleness is the caller's read of `startedAt`, not a server flag.
 */
export const GET = withChaos(async (): Promise<Response> => {
  const body: InsightsResponse = { run: await latestRun() };
  return Response.json(body);
});
