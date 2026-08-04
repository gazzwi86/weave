import { z } from "zod";

/**
 * Phase 2 of the axioms epic (axioms-and-reasoner.md §19.3 task 11). Mirrors
 * `lib/reason/store.ts`'s TypeScript interfaces field-for-field — those are
 * the actual DB row shapes these routes return, this file is only the wire
 * contract on top of them.
 */

export const AxiomKindSchema = z.enum(["check", "derivation", "vocabulary"]);
export type AxiomKind = z.infer<typeof AxiomKindSchema>;

export const AxiomRowSchema = z.object({
  iri: z.string(),
  kind: AxiomKindSchema,
  label: z.string(),
  graph: z.string(),
  enabled: z.boolean(),
  severity: z.string().nullable(),
  source: z.string().nullable(),
  quote: z.string().nullable(),
});
export type AxiomRow = z.infer<typeof AxiomRowSchema>;

/** GET /api/v1/axioms response. */
export const AxiomsResponseSchema = z.object({
  axioms: z.array(AxiomRowSchema),
});
export type AxiomsResponse = z.infer<typeof AxiomsResponseSchema>;

export const DerivationRunStatusSchema = z.enum([
  "running",
  "done",
  "capped",
  "degraded",
  "failed",
]);
export type DerivationRunStatus = z.infer<typeof DerivationRunStatusSchema>;

export const DerivationRunRowSchema = z.object({
  id: z.string(),
  graph: z.string(),
  status: DerivationRunStatusSchema,
  requestedBy: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  iterations: z.number().nullable(),
  derived: z.number().nullable(),
  detail: z
    .string()
    .nullable()
    .describe("Capped/degraded/failed reason; null on a clean run"),
});
export type DerivationRunRow = z.infer<typeof DerivationRunRowSchema>;

/** GET /api/v1/derivations/runs response — most recent first. */
export const DerivationRunsResponseSchema = z.object({
  runs: z.array(DerivationRunRowSchema),
});
export type DerivationRunsResponse = z.infer<typeof DerivationRunsResponseSchema>;

const PremiseTermSchema = z.union([
  z.object({ type: z.literal("iri"), value: z.string() }),
  z.object({
    type: z.literal("literal"),
    value: z.string(),
    datatype: z.string().optional(),
    lang: z.string().optional(),
  }),
  z.object({ type: z.literal("bnode"), value: z.string() }),
]);

export const DerivedFactRowSchema = z.object({
  runId: z.string(),
  seq: z.number(),
  axiomIri: z.string(),
  iteration: z.number(),
  s: z.string(),
  p: z.string(),
  o: z.string(),
  oKind: z.string(),
  oDatatype: z.string(),
  oLang: z.string(),
  premises: z.record(z.string(), PremiseTermSchema),
  status: z.enum(["pending", "excluded", "applied"]),
});
export type DerivedFactRow = z.infer<typeof DerivedFactRowSchema>;

/** GET /api/v1/derivations/runs/\{id\} response. */
export const DerivationRunDetailSchema = DerivationRunRowSchema.extend({
  facts: z.array(DerivedFactRowSchema),
});
export type DerivationRunDetail = z.infer<typeof DerivationRunDetailSchema>;

/** POST /api/v1/derivations/runs request body — `graph` defaults to the main
 *  graph server-side (see the route), so it is optional here. */
export const StartDerivationRunSchema = z.object({
  graph: z.string().optional(),
});
export type StartDerivationRun = z.infer<typeof StartDerivationRunSchema>;

/** POST /api/v1/derivations/runs response — the run has been enqueued, not
 *  yet finished (same shape as drift's `DriftRunEnqueuedSchema`). */
export const DerivationRunEnqueuedSchema = z.object({
  id: z.string(),
});
export type DerivationRunEnqueued = z.infer<typeof DerivationRunEnqueuedSchema>;
