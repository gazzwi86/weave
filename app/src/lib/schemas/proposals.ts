import { z } from "zod";

import { ModelVersionSchema } from "./graph.ts";

export const ChangeTagSchema = z.enum(["ADD", "MOD", "DEL", "PAGE"]);
export const ProposalStatusSchema = z.enum(["draft", "open", "merged"]);

/** Tri-state review outcome (P5) — see migrations/0011_ingest.sql. */
export const ChangeStatusSchema = z.enum(["pending", "accepted", "rejected"]);

/** An object term as a caller states it — the dictionary's own three literal facets. */
export const StagedTermSchema = z.object({
  type: z.enum(["iri", "literal"]),
  value: z.string().min(1),
  datatype: z.string().optional().describe("Literal datatype IRI"),
  lang: z.string().optional().describe("Literal language tag"),
});
export type StagedTerm = z.infer<typeof StagedTermSchema>;

/** One explicit quad delta. `del` stages a retraction of exactly this triple. */
export const StagedTripleSchema = z.object({
  op: z.enum(["add", "del"]),
  s: z.string().min(1).describe("Subject IRI"),
  p: z.string().min(1).describe("Predicate IRI"),
  o: StagedTermSchema,
});
export type StagedTriple = z.infer<typeof StagedTripleSchema>;

/**
 * `quote`/`confidence`/`status` are ADDITIVE (P5): the frozen fields above stay
 * exactly what they were, so an existing caller sees the same object it always did.
 * Manual changes simply never carry the three new members.
 *
 * `triples` is ADDITIVE (2026-07-31) and is the delta EXACTLY as the caller stated
 * it — echoed back so a reader can rebuild the staged fact rather than re-parse the
 * prose in `note`. The Explore canvas renders unmerged changes as drafts off it,
 * which is what makes a drafted relationship survive a reload; a change whose delta
 * was derived server-side (the original four-string form grammar) has no `triples`.
 */
export const ProposalChangeSchema = z.object({
  entity: z.string(),
  kind: z.string().describe("Kind label (or 'Wiki page' for PAGE changes)"),
  tag: ChangeTagSchema,
  note: z.string(),
  reviewed: z.boolean(),
  quote: z.string().optional().describe("Verbatim source passage (AI-derived changes)"),
  confidence: z.number().min(0).max(1).optional(),
  status: ChangeStatusSchema.optional(),
  triples: z
    .array(StagedTripleSchema)
    .optional()
    .describe("The stated delta, verbatim — absent when the store derived it"),
});
export type ProposalChange = z.infer<typeof ProposalChangeSchema>;

export const ProposalConflictSchema = z.object({
  question: z.string(),
  options: z.array(z.object({ label: z.string(), source: z.string() })),
  pick: z.number().int().nullable(),
});

export const ProposalSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: ProposalStatusSchema,
  owner: z.string(),
  opened: z.string(),
  mergedOn: z.string().optional(),
  intent: z.string().describe("prov:hadPlan"),
  approvals: z.number().int(),
  changes: z.array(ProposalChangeSchema),
  conflicts: z.array(ProposalConflictSchema),
});
export type Proposal = z.infer<typeof ProposalSchema>;

export const TripleDiffSchema = z.object({
  label: z.string(),
  groups: z.array(
    z.object({
      subject: z.string(),
      provenance: z.string(),
      triples: z.array(z.object({ op: z.enum(["add", "del"]), text: z.string() })),
    }),
  ),
});
export type TripleDiff = z.infer<typeof TripleDiffSchema>;

/** Versions & changes page slice. */
export const ProposalsResponseSchema = z.object({
  currentVersion: z.string(),
  versions: z.array(ModelVersionSchema),
  proposals: z.array(ProposalSchema),
  tripleDiffs: z.record(z.string(), TripleDiffSchema),
});
export type ProposalsResponse = z.infer<typeof ProposalsResponseSchema>;

/**
 * One `sh:ValidationResult` that refused a merge — the SHACL vocabulary's own member
 * names, so a caller that knows SHACL needs no translation table. Always severity
 * `Violation`: warnings and info never block (§6 makes `sh:severity` the gate split).
 */
export const MergeBlockerSchema = z.object({
  focusNode: z.string().describe("sh:focusNode — the IRI that failed"),
  resultPath: z.string().describe("sh:resultPath"),
  inversePath: z.boolean().describe("true when resultPath is an sh:inversePath"),
  value: z.string().nullable().describe("sh:value — null for min-count/has-value"),
  resultSeverity: z.enum(["Violation", "Warning", "Info"]).describe("sh:severity"),
  sourceShape: z.string().describe("sh:sourceShape, as the shape id"),
  sourceConstraintComponent: z.string(),
  resultMessage: z.string().describe("sh:resultMessage, verbatim"),
});
export type MergeBlocker = z.infer<typeof MergeBlockerSchema>;

/** POST /proposals/\{id\}/merge response — see the route for why a refusal is a 200. */
export const MergeResponseSchema = z.object({
  merged: z.boolean().describe("false = the SHACL gate refused; nothing was written"),
  blocking: z
    .array(MergeBlockerSchema)
    .describe("The violations that refused it. Empty on a merge that went through."),
  added: z.number().int().describe("Triples added to main"),
  removed: z.number().int().describe("Triples removed from main"),
});
export type MergeResponse = z.infer<typeof MergeResponseSchema>;

/**
 * POST /proposals/\{id\}/changes body. `triples`, when present, states the exact delta
 * to stage (the P5 grammar: any fact, not just label/type/comment) and the display
 * strings become the reviewable description; absent, the delta is derived from them
 * (the original form grammar — see store/proposals.ts).
 */
export const NewChangeSchema = z.object({
  entity: z.string().min(1),
  kind: z.string().min(1),
  tag: ChangeTagSchema,
  note: z.string().min(1),
  triples: z.array(StagedTripleSchema).min(1).max(200).optional(),
  // Ingest-only, additive: a candidate's source quote and confidence, and a
  // pre-scored outcome. `status: "rejected"` (only a staging caller sets this — an
  // undefined kind/connector, the P5 review-budget decision (.SPEC.md §10)) stages the row WITHOUT
  // writing branch quads (src/lib/store/proposals.ts `stage`), because nothing an AI
  // extracts is ever applied to the graph — a rejected claim is not even staged as a
  // fact, only recorded as a reviewable "no".
  quote: z.string().optional(),
  confidence: z.number().min(0).max(1).optional(),
  status: ChangeStatusSchema.optional(),
  reviewNote: z.string().optional(),
});
export type NewChange = z.infer<typeof NewChangeSchema>;

/** PATCH /api/v1/proposals/\{id\}/changes/\{seq\} body — the human review action. */
export const ChangeReviewSchema = z
  .object({
    status: z.enum(["accepted", "rejected"]),
    reviewNote: z.string().min(1).optional(),
  })
  .refine((v) => v.status !== "rejected" || v.reviewNote !== undefined, {
    message: "Rejecting an AI-derived change requires a reviewNote.",
    path: ["reviewNote"],
  });
export type ChangeReview = z.infer<typeof ChangeReviewSchema>;

/** POST /api/v1/proposals body — "Start a change proposal". `intent` becomes prov:hadPlan. */
export const NewProposalSchema = z.object({
  name: z.string().min(1),
  intent: z.string().optional(),
});
export type NewProposal = z.infer<typeof NewProposalSchema>;

/** POST /api/v1/versions body — the required release note the publish drawer collects. */
export const PublishRequestSchema = z.object({
  releaseNote: z.string().min(1),
});
export type PublishRequest = z.infer<typeof PublishRequestSchema>;
