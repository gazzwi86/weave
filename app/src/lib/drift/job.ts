/**
 * The `drift.detect` pg-boss job — a Steward-visible on-demand action (§10 P5
 * decisions: no cron). Runs the three mechanical checks plus the one LLM
 * contradiction check, then writes everything as `drift_finding` rows.
 *
 * Registered here rather than run inline in the route: the LLM check can take
 * long enough that a synchronous POST would be a bad HTTP citizen — the existing
 * job-queue pattern (ingest, interviews) already solves that.
 */
import { registerJobHandler } from "../jobs/boss";

import { checkNoDescription, checkOrphanedTerms, checkStale } from "./checks";
import { checkContradictions } from "./contradictions";
import { finishRun } from "./store";

export async function runDrift(runId: string): Promise<void> {
  const mechanical = [
    ...(await checkStale()),
    ...(await checkOrphanedTerms()),
    ...(await checkNoDescription()),
  ];
  const contradictions = await checkContradictions();
  await finishRun(runId, contradictions === null ? "degraded" : "done", [
    ...mechanical,
    ...(contradictions ?? []),
  ]);
}

registerJobHandler("drift.detect", async (data) => {
  const { runId } = data as { runId: string };
  await runDrift(runId);
});
