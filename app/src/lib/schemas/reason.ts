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
  bodyHash: z.string().nullable(),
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
  bodyHash: z.string().nullable(),
});
export type DerivedFactRow = z.infer<typeof DerivedFactRowSchema>;

/** GET /api/v1/derivations/runs/\{id\} response. */
export const DerivationRunDetailSchema = DerivationRunRowSchema.extend({
  facts: z.array(DerivedFactRowSchema),
});
export type DerivationRunDetail = z.infer<typeof DerivationRunDetailSchema>;

/**
 * GET /api/v1/derivations/runs/\{id\} view the route actually returns, on
 * top of the raw `DerivedFactRow`/`DerivationRunDetail` DB shapes above:
 * axioms-and-reasoner.md §19.6 task 2. `sentence` is `renderClaimSentence`
 * (readability.ts) rendered per fact; `monotonic`/`monotonicDetail` is
 * `assertMonotonic` (monotonic.ts) re-run over the fact's rule body, once
 * per distinct axiom in the run — decision 3's card "also carries the
 * monotonicity verdict". A sibling of the raw schemas, not a replacement:
 * nothing else reads `DerivationRunDetailSchema` yet, but Phase 4's Why
 * panel (justify.ts) is documented to want the raw premises shape, so it
 * stays untouched.
 */
export const DerivationRunFactViewSchema = DerivedFactRowSchema.extend({
  sentence: z.string(),
  monotonic: z.boolean(),
  monotonicDetail: z.string().nullable(),
});
export type DerivationRunFactView = z.infer<typeof DerivationRunFactViewSchema>;

export const DerivationRunDetailViewSchema = DerivationRunRowSchema.extend({
  facts: z.array(DerivationRunFactViewSchema),
});
export type DerivationRunDetailView = z.infer<typeof DerivationRunDetailViewSchema>;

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

/** POST /api/v1/derivations/runs/\{id\}/exclusions request body
 *  (axioms-and-reasoner.md §19.7 task 2). Excluding is a per-conclusion
 *  decision, never re-proposed once excluded — decision 3, "review by rule,
 *  not by fact". */
export const ExcludeFactsRequestSchema = z.object({
  seqs: z.array(z.number().int().nonnegative()).min(1).max(500),
  reason: z.string().optional(),
});
export type ExcludeFactsRequest = z.infer<typeof ExcludeFactsRequestSchema>;

export const ExcludeFactsResponseSchema = z.object({
  excluded: z.number(),
});
export type ExcludeFactsResponse = z.infer<typeof ExcludeFactsResponseSchema>;

/** POST /api/v1/derivations/runs/\{id\}/apply request body — task 3. */
export const ApplyRunRequestSchema = z.object({
  exclude: z.array(z.number().int().nonnegative()).max(500).optional(),
});
export type ApplyRunRequest = z.infer<typeof ApplyRunRequestSchema>;

export const ApplyRunResponseSchema = z.object({
  proposalId: z.string(),
  applied: z.number(),
  excluded: z.number(),
});
export type ApplyRunResponse = z.infer<typeof ApplyRunResponseSchema>;

/**
 * GET /api/v1/derivations/runs/\{id\}/facts/\{seq\}/proof response — the Why?
 * panel (§7.4, §19.7 task 5). Recursive: each node is one instantiated
 * antecedent triple, `axiomIri: null` marks an asserted leaf (no further
 * derivation found). No cycle field — the tree is acyclic by construction
 * (justify.ts only cites earlier iterations), so there is nothing to guard.
 */
export interface ProofNodeView {
  sentence: string;
  axiomIri: string | null;
  axiomLabel: string | null;
  // T5 (council-remediation.md): true when the rule that fired this node has
  // a body today that no longer hashes the same as when the fact was
  // derived. Always false for an asserted leaf (axiomIri null) or a fact with
  // no snapshot to compare against.
  staleRule: boolean;
  children: ProofNodeView[];
}
export const ProofNodeViewSchema: z.ZodType<ProofNodeView> = z.lazy(() =>
  z.object({
    sentence: z.string(),
    axiomIri: z.string().nullable(),
    axiomLabel: z.string().nullable(),
    staleRule: z.boolean(),
    children: z.array(ProofNodeViewSchema),
  }),
);

export const ProofResponseSchema = z.object({
  proof: ProofNodeViewSchema,
  partial: z.boolean().optional(),
});
export type ProofResponse = z.infer<typeof ProofResponseSchema>;
