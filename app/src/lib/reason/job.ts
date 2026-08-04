/**
 * The `reason.run` pg-boss job. Same lifecycle as `insights.suggest` and
 * `drift.detect`: on demand, never on a cron, off the request thread because
 * a fixed-point run over a large graph is too slow for a synchronous POST.
 * `executeRun` (run.ts) owns the failure-degrades-the-row contract; this file
 * is only the queue registration.
 */
import { registerJobHandler } from "../jobs/boss";

import { executeRun } from "./run";

registerJobHandler("reason.run", async (data) => {
  const { runId, graph, requestedBy } = data as {
    runId: string;
    graph: string;
    requestedBy: string;
  };
  await executeRun(runId, graph, requestedBy);
});
