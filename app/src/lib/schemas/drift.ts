import { z } from "zod";

/**
 * Ontology self-drift detector (P5, .SPEC.md "P5 decisions" 2026-07-30 + item 6 of
 * the P5 handoff). A run is Steward-triggered (on demand, no cron) and writes
 * `drift_finding` rows a Steward reads on Constitution → Overview. Nothing here
 * auto-merges — a finding is a claim card, at most dismissible.
 */

export const DriftFindingKindSchema = z.enum([
  "stale",
  "orphaned-term",
  "no-description",
  "contradiction",
]);
export type DriftFindingKind = z.infer<typeof DriftFindingKindSchema>;

export const DriftFindingSchema = z.object({
  id: z.string(),
  kind: DriftFindingKindSchema,
  subjectIri: z.string(),
  detail: z.string().describe("Short machine-derived description of the finding"),
  quote: z.string().nullable().describe("Rationale quote (contradiction findings only)"),
  wikiPath: z.string().nullable().describe("Wiki page the quote came from"),
  sentence: z
    .string()
    .nullable()
    .describe("Plain-language rendering — renderClaimSentence or a mechanical template"),
  dismissedAt: z.string().nullable(),
});
export type DriftFinding = z.infer<typeof DriftFindingSchema>;

/**
 * 'degraded' means the LLM contradiction check could not run — no key, wrong
 * tier, timeout, empty output or a budget hard stop; the mechanical checks
 * still ran. Which reason is `failureReason`, not the status.
 */
export const DriftRunStatusSchema = z.enum(["running", "done", "degraded"]);
export type DriftRunStatus = z.infer<typeof DriftRunStatusSchema>;

export const DriftRunSchema = z.object({
  id: z.string(),
  requestedBy: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  status: DriftRunStatusSchema,
  /** The caught error's message for a 'degraded' run; `null` otherwise, and for
   * any run recorded before this column existed. */
  failureReason: z.string().nullable(),
  findings: z.array(DriftFindingSchema),
});
export type DriftRun = z.infer<typeof DriftRunSchema>;

/** POST /api/v1/drift/runs response — the run has been enqueued, not yet finished. */
export const DriftRunEnqueuedSchema = z.object({
  id: z.string(),
});
export type DriftRunEnqueued = z.infer<typeof DriftRunEnqueuedSchema>;

/** GET /api/v1/drift/runs response — recent runs, most recent first. */
export const DriftRunsResponseSchema = z.object({
  runs: z.array(DriftRunSchema),
});
export type DriftRunsResponse = z.infer<typeof DriftRunsResponseSchema>;

/** PATCH /api/v1/drift/findings/\{id\} body — dismiss only, never un-dismiss. */
export const PatchDriftFindingSchema = z.object({
  dismissed: z.literal(true),
});
export type PatchDriftFinding = z.infer<typeof PatchDriftFindingSchema>;
