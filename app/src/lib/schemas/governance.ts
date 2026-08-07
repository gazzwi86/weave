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
  /** `shacl/applicability.ts`'s `applicable` — optional so a caller that has
   *  not (yet) run validation is not forced to fake a value; the Checks tab
   *  reads a missing field as "unknown" (`checksDerive.ts`). */
  applicable: z.boolean().nullable().optional(),
});
export type Rule = z.infer<typeof RuleSchema>;

/** The constraint components the rule drawer can express, in its own order.
 *  Exactly the six `shacl/constraints.ts` compiles: the drawer may not name a
 *  seventh it would refuse. `sh:sparql` was that seventh until 2026-08-07 —
 *  it has no compiled component and needs a real SHACL engine, so every author
 *  who picked it got a `ShaclError` at save. */
export const ConstraintTypeSchema = z.enum([
  "required",
  "minmax",
  "datatype",
  "pattern",
  "enum",
  "range",
]);
export type ConstraintType = z.infer<typeof ConstraintTypeSchema>;

/** POST /api/v1/governance/rule — the rule drawer's form, committed by hand or
 * from a draft. `id` doubles as the shape name (`bellbird:<id>`); committing an
 * id that already exists in the store overwrites that shape (edit-in-place). */
export const NewRuleSchema = z.object({
  id: z.string().regex(/^[A-Za-z][A-Za-z0-9]*$/, "Shape name must be a bare identifier"),
  targetKindId: KindIdSchema,
  targetLabel: z.string().min(1),
  path: z.string().min(1),
  constraintType: ConstraintTypeSchema,
  severity: z.enum(["Violation", "Warning", "Info"]),
  message: z.string().min(1).max(400),
});
export type NewRule = z.infer<typeof NewRuleSchema>;

/** POST /api/v1/governance/statement — a new governing sentence, hand-authored. */
export const NewStatementSchema = z.object({
  name: z.string().min(1),
  document: z.string().min(1),
  section: z.string().min(1),
  quote: z.string().min(1),
  rfc: z.enum(["MUST", "SHOULD", "MAY"]),
  modelledAs: z.string().optional(),
  dictates: z.array(z.string()).optional(),
});
export type NewStatement = z.infer<typeof NewStatementSchema>;

/** PATCH /api/v1/governance/statement/\{name\} — every field optional. */
export const StatementPatchSchema = NewStatementSchema.omit({ name: true }).partial();
export type StatementPatch = z.infer<typeof StatementPatchSchema>;

/** POST /api/v1/governance/rule-draft — the plain-language rule a steward typed. */
export const RuleDraftRequestSchema = z.object({
  description: z.string().min(1).max(2000),
});
export type RuleDraftRequest = z.infer<typeof RuleDraftRequestSchema>;

/** One drafted shape, in the rule drawer's own field shape. */
export const RuleDraftSchema = z.object({
  name: z.string().describe("Shape name, written as bellbird:<name>"),
  targetKindId: KindIdSchema,
  path: z.string().describe("sh:path as a CURIE, e.g. bellbird:classification"),
  constraintType: ConstraintTypeSchema,
  severity: z.enum(["Violation", "Warning", "Info"]),
  message: z.string().describe("sh:message, shown verbatim on every result"),
});
export type RuleDraft = z.infer<typeof RuleDraftSchema>;

export const RuleDraftResponseSchema = z.object({
  draft: RuleDraftSchema,
  agent: z
    .object({
      name: z.string(),
      type: z.literal("SoftwareAgent"),
      model: z.string(),
      prompt: z.string().describe("Prompt asset and version the draft followed"),
    })
    .describe(
      "prov:SoftwareAgent attribution for the draft. The steward commits the rule, so the agent is never the one that writes it",
    ),
});
export type RuleDraftResponse = z.infer<typeof RuleDraftResponseSchema>;

/**
 * One violation, ranked (T11, council-remediation.md — replaces the Checks
 * tab's shapes/violations/warnings scoreboard with a queue the highest-cost
 * gap sorts to the top of). `blastRadius` is real graph signal, not an
 * invented weight: out-degree over the `serving` connector — how many
 * distinct things the failing node serves. A node nothing serves gets 0, the
 * same as a shape whose target carries no `serving` edge at all.
 */
export const DecisionQueueItemSchema = z.object({
  ruleId: z.string(),
  severity: z.enum(["violation", "warning"]),
  node: z.string().describe("Graph node id of the focus entity"),
  message: z.string(),
  blastRadius: z.number().int(),
});
export type DecisionQueueItem = z.infer<typeof DecisionQueueItemSchema>;

/** A node that is the ONLY `serving` source for at least one target — losing
 *  it strands every node in `targets` with no alternate. */
export const SinglePointOfFailureSchema = z.object({
  node: z.string(),
  targets: z.array(z.string()),
});
export type SinglePointOfFailure = z.infer<typeof SinglePointOfFailureSchema>;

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
  /** Violations ranked by blast radius, highest cost first — Checks tab's
   *  decision queue (T11). */
  decisionQueue: z.array(DecisionQueueItemSchema),
  singlePointsOfFailure: z.array(SinglePointOfFailureSchema),
});
export type GovernanceResponse = z.infer<typeof GovernanceResponseSchema>;
