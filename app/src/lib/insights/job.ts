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
  const cards = await suggestCards();
  await finishRun(runId, cards === null ? "degraded" : "done", cards ?? []);
}

registerJobHandler("insights.suggest", async (data) => {
  const { runId } = data as { runId: string };
  await runInsights(runId);
});
