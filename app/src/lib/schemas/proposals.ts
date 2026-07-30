import { z } from "zod";

import { ModelVersionSchema } from "./graph.ts";

export const ChangeTagSchema = z.enum(["ADD", "MOD", "DEL", "PAGE"]);
export const ProposalStatusSchema = z.enum(["draft", "open", "merged"]);

export const ProposalChangeSchema = z.object({
  entity: z.string(),
  kind: z.string().describe("Kind label (or 'Wiki page' for PAGE changes)"),
  tag: ChangeTagSchema,
  note: z.string(),
  reviewed: z.boolean(),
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

/** POST /proposals/\{id\}/changes body. */
export const NewChangeSchema = z.object({
  entity: z.string().min(1),
  kind: z.string().min(1),
  tag: ChangeTagSchema,
  note: z.string().min(1),
});
export type NewChange = z.infer<typeof NewChangeSchema>;
