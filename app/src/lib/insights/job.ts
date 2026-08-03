/**
 * The `insights.suggest` pg-boss job. Same lifecycle as `drift.detect`: on demand,
 * never on a cron, and off the request thread because the model call is slow enough
 * that a synchronous POST would be a bad HTTP citizen.
 *
 * No model key means no cards, and the run says so: 'degraded', not 'done' with an
 * empty list. Insights without a model is an empty screen, not a clean bill of health.
 */
import { registerJobHandler } from "../jobs/boss";

import { finishRun } from "./store";
import { suggestCards } from "./suggest";

export async function runInsights(runId: string): Promise<void> {
  try {
    const cards = await suggestCards();
    await finishRun(runId, cards === null ? "degraded" : "done", cards ?? []);
  } catch (e) {
    // Anything that throws before the write above orphans the run at
    // 'running' forever — pg-boss's own retry/failure bookkeeping is
    // invisible to insight_run. Mark it degraded so the UI stops spinning,
    // then rethrow so pg-boss still records the failure and retries.
    await finishRun(runId, "degraded", []);
    throw e;
  }
}

registerJobHandler("insights.suggest", async (data) => {
  const { runId } = data as { runId: string };
  await runInsights(runId);
});
