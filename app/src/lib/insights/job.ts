/**
 * The `insights.suggest` pg-boss job. Same lifecycle as `drift.detect`: on demand,
 * never on a cron, and off the request thread because the model call is slow enough
 * that a synchronous POST would be a bad HTTP citizen.
 *
 * A model layer failure means no cards, and the run says so: 'degraded', not 'done'
 * with an empty list, with the reason (runFailureReason) attached so the UI can say
 * what actually happened instead of assuming "no model key".
 */
import { registerJobHandler } from "../jobs/boss";

import { runFailureReason } from "../jobs/reason";

import { finishRun, runRequestedBy } from "./store";
import { suggestCards } from "./suggest";

export async function runInsights(runId: string): Promise<void> {
  try {
    // The model's graph lookups run as whoever asked for the run (jobPrincipal
    // falls back to the read-only system principal if they have since left);
    // suggestCards resolves that and also attributes the ledger row to them.
    // `undefined` executor: suggestCards reaches for the pool itself, so this
    // handler never touches one and stays testable without a database.
    const result = await suggestCards(undefined, await runRequestedBy(runId));
    if (Array.isArray(result)) {
      await finishRun(runId, "done", result, null);
    } else {
      await finishRun(runId, "degraded", [], result.reason);
    }
  } catch (e) {
    // Anything that throws before the write above orphans the run at
    // 'running' forever — pg-boss's own retry/failure bookkeeping is
    // invisible to insight_run. Mark it degraded so the UI stops spinning,
    // then rethrow so pg-boss still records the failure and retries.
    await finishRun(runId, "degraded", [], runFailureReason(e));
    throw e;
  }
}

registerJobHandler("insights.suggest", async (data) => {
  const { runId } = data as { runId: string };
  await runInsights(runId);
});
