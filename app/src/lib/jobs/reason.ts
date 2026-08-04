/**
 * Turns a caught error into the string `insight_run.failure_reason` /
 * `drift_run.failure_reason` stores — shared by src/lib/insights/job.ts and
 * src/lib/drift/job.ts so the trust boundary lives in one place, not two.
 *
 * The AI config errors (NoModelKeyError, ModelUnavailableError,
 * EmptyModelOutputError, BudgetExceededError) are already written for a
 * person to read — `ModelUnavailableError`'s message names the model, the
 * elapsed time and the OLLAMA_CONTEXT_LENGTH knob. Their `.message` goes
 * through verbatim.
 *
 * Anything else — a DB error, a bad prompt render, a malformed model reply —
 * is an internal failure whose message may hold detail no user should see
 * (a query fragment, a file path, a stack-adjacent string). It is logged for
 * whoever reads server logs and replaced with a generic sentence before it
 * reaches a run row a workspace member can read.
 */
import { isAiConfigError } from "../ai/complete";

const GENERIC_REASON = "The run failed unexpectedly. Check the server logs.";

export function runFailureReason(e: unknown): string {
  if (isAiConfigError(e)) return e.message;
  console.error("job failed", e);
  return GENERIC_REASON;
}
