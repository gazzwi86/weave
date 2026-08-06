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
import { runFailureReason } from "../jobs/reason";

import { checkNoDescription, checkOrphanedTerms, checkStale } from "./checks";
import { checkContradictions } from "./contradictions";
import { finishRun, runRequestedBy } from "./store";

export async function runDrift(runId: string): Promise<void> {
  try {
    const mechanical = [
      ...(await checkStale()),
      ...(await checkOrphanedTerms()),
      ...(await checkNoDescription()),
    ];
    // The model's graph lookups run as whoever asked for the run (jobPrincipal
    // falls back to the read-only system principal if they have since left);
    // checkContradictions resolves that and also attributes the ledger row to
    // them. `undefined` executor: checkContradictions reaches for the pool
    // itself, so this handler never touches one and stays testable without a
    // database.
    const contradictions = await checkContradictions(
      undefined,
      await runRequestedBy(runId),
    );
    if (Array.isArray(contradictions)) {
      await finishRun(runId, "done", [...mechanical, ...contradictions], null);
    } else {
      await finishRun(runId, "degraded", mechanical, contradictions.reason);
    }
  } catch (e) {
    // Same hole as insights/job.ts: anything that throws before the write
    // above orphans the run at 'running' forever. Mark it degraded so the UI
    // stops spinning, then rethrow so pg-boss still records the failure and
    // retries.
    await finishRun(runId, "degraded", [], runFailureReason(e));
    throw e;
  }
}

registerJobHandler("drift.detect", async (data) => {
  const { runId } = data as { runId: string };
  await runDrift(runId);
});
