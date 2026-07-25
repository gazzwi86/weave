import { z } from "zod";

import { KindIdSchema } from "./graph.ts";

export const GovDocumentSchema = z.object({
  name: z.string(),
  category: z.string(),
});
export type GovDocument = z.infer<typeof GovDocumentSchema>;

/** A governing sentence, sourced (dcterms:source, prov:wasQuotedFrom). */
export const StatementSchema = z.object({
  name: z.string(),
  document: z.string(),
  section: z.string(),
  quote: z.string(),
  rfc: z.enum(["MUST", "SHOULD", "MAY"]).describe("RFC-2119 keyword → SHACL severity"),
  shape: z.string().nullable().describe("Enforcing SHACL shape id, null = recorded only"),
  modelledAs: z
    .string()
    .optional()
    .describe("Graph node id this statement is modelled as"),
  dictates: z
    .array(z.string())
    .optional()
    .describe("Graph node ids this statement dictates"),
});
export type Statement = z.infer<typeof StatementSchema>;

export const RuleFailSchema = z.object({
  node: z.string().describe("Graph node id of the focus entity"),
  focus: z.string().describe("sh:focusNode IRI"),
  path: z.string(),
  value: z.string(),
  message: z.string().describe("sh:resultMessage, verbatim"),
});

/** SHACL shape with its current ValidationReport rows. */
export const RuleSchema = z.object({
  id: z.string(),
  targetKind: KindIdSchema,
  targetLabel: z.string(),
  path: z.string(),
  severity: z.enum(["violation", "warning"]),
  targets: z.number().int(),
  constraint: z.string(),
  message: z.string(),
  source: z.string().optional(),
  note: z.string().optional(),
  fails: z.array(RuleFailSchema),
});
export type Rule = z.infer<typeof RuleSchema>;

/** Governance page slice (Documents / Statements / Rules tabs). */
export const GovernanceResponseSchema = z.object({
  documents: z.array(GovDocumentSchema),
  statements: z.array(StatementSchema),
  rules: z.array(RuleSchema),
  stats: z.object({
    shapes: z.number().int(),
    violations: z.number().int(),
    warnings: z.number().int(),
  }),
});
export type GovernanceResponse = z.infer<typeof GovernanceResponseSchema>;
