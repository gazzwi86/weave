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
 * `triples` is THE DELTA THIS CHANGE STAGES — stated verbatim when the caller supplied
 * it, and (since 2026-07-31) recorded by the store when it derived one instead. It is
 * echoed back so a reader can rebuild the staged fact rather than re-parse the prose in
 * `note`; the Explore canvas renders unmerged changes as drafts off it, which is what
 * makes a drafted relationship survive a reload. It is also what MERGE replays: a change
 * with no `triples` (a PAGE edit, a pre-scored rejection, a row staged before this
 * existed) contributes no quads to main.
 *
 * `reviewed` is GONE (2026-07-31, migrations/0020). It was a tick box meaning "someone
 * looked" beside a `status` meaning "someone decided", it was never persisted, and
 * review progress is now (accepted + rejected) / total off `status` alone.
 */
export const ProposalChangeSchema = z.object({
  entity: z.string(),
  kind: z.string().describe("Kind label (or 'Wiki page' for PAGE changes)"),
  tag: ChangeTagSchema,
  note: z.string(),
  quote: z.string().optional().describe("Verbatim source passage (AI-derived changes)"),
  confidence: z.number().min(0).max(1).optional(),
  status: ChangeStatusSchema.optional(),
  triples: z
    .array(StagedTripleSchema)
    .optional()
    .describe("The delta this change stages — absent when it stages no quads"),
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
  /**
   * The version that published this proposal (migrations/0020). Absent means it is
   * still on THE CHANGESET — the pool of merged-but-unpublished changes — which is
   * exactly `status === "merged" && publishedInVersionId === undefined`.
   */
  publishedInVersionId: z.string().optional(),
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
  sourceShape: z
    .string()
    .describe("sh:sourceShape, as the shape IRI (shacl/render.ts's shapeIri())"),
  sourceConstraintComponent: z.string(),
  resultMessage: z.string().describe("sh:resultMessage, verbatim"),
});
export type MergeBlocker = z.infer<typeof MergeBlockerSchema>;

/**
 * POST /proposals/\{id\}/merge body (2026-07-31). A merge takes ONLY the accepted
 * changes, so the request has to say what becomes of the rest: every seq named in
 * `reject` is rejected in place (the "reject without feedback" choice in the pre-merge
 * modal — no `reviewNote`, which is why this is not `PATCH .../changes/{seq}`), and
 * every other non-accepted change moves to an auto-created follow-up proposal.
 *
 * Absent, the body is `{}` and everything non-accepted moves. That default is the safe
 * one: nothing is silently dropped, and the follow-up is a proposal a human can open.
 */
export const MergeRequestSchema = z.object({
  reject: z
    .array(z.number().int().nonnegative())
    .optional()
    .describe("Seqs to reject outright rather than carry to the follow-up proposal"),
});
export type MergeRequest = z.infer<typeof MergeRequestSchema>;

/** POST /proposals/\{id\}/merge response — see the route for why a refusal is a 200. */
export const MergeResponseSchema = z.object({
  merged: z.boolean().describe("false = the SHACL gate refused; nothing was written"),
  blocking: z
    .array(MergeBlockerSchema)
    .describe("The violations that refused it. Empty on a merge that went through."),
  added: z.number().int().describe("Triples added to main"),
  removed: z.number().int().describe("Triples removed from main"),
  followUpId: z
    .string()
    .optional()
    .describe("The follow-up proposal the non-accepted changes moved to, if any"),
  movedToFollowUp: z.number().int().describe("Changes carried to the follow-up proposal"),
  rejected: z.number().int().describe("Changes rejected in place by this merge"),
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
