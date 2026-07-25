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

/** POST /proposals/{id}/changes body. */
export const NewChangeSchema = z.object({
  entity: z.string().min(1),
  kind: z.string().min(1),
  tag: ChangeTagSchema,
  note: z.string().min(1),
});
export type NewChange = z.infer<typeof NewChangeSchema>;
