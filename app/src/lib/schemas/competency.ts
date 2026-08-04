import { z } from "zod";

/**
 * Competency question wire schemas (axioms-and-reasoner.md §16.2, §19.6 task 4).
 * A competency question is a saved SPARQL ASK/SELECT plus an expected shape — the
 * capability test SHACL and the eval suite don't cover: "is this model finished?"
 */
export const CqExpectKindSchema = z.enum(["ask", "rows_min"]);

export const CompetencyQuestionRowSchema = z.object({
  id: z.string(),
  question: z.string(),
  sparql: z.string(),
  expectKind: CqExpectKindSchema,
  expectValue: z.string(),
  enabled: z.boolean(),
  source: z.string().nullable(),
});
export type CompetencyQuestionRow = z.infer<typeof CompetencyQuestionRowSchema>;

/** POST body — a question always lands enabled; `enforceable` comes back in the
 *  response, it is never client-authored (the sibling of the monotonicity gate:
 *  a save-time server verdict, not a client claim). */
export const NewCompetencyQuestionSchema = z.object({
  question: z.string().min(1),
  sparql: z.string().min(1).max(4000),
  expectKind: CqExpectKindSchema,
  expectValue: z.string().min(1),
  source: z.string().nullable().default(null),
});
export type NewCompetencyQuestion = z.infer<typeof NewCompetencyQuestionSchema>;

/** PATCH body — every field but `id` is editable; `enabled` toggles it without a
 *  delete (a question the business no longer cares about is worth keeping, off). */
export const UpdateCompetencyQuestionSchema = z.object({
  question: z.string().min(1),
  sparql: z.string().min(1).max(4000),
  expectKind: CqExpectKindSchema,
  expectValue: z.string().min(1),
  source: z.string().nullable().default(null),
  enabled: z.boolean().default(true),
});
export type UpdateCompetencyQuestion = z.infer<typeof UpdateCompetencyQuestionSchema>;

/** A saved question plus whether it CAN run at all — a different axis from
 *  whether it currently passes (§19.6 G2 addition: inert is not failing). */
export const SavedCompetencyQuestionSchema = CompetencyQuestionRowSchema.extend({
  enforceable: z.boolean(),
  /** Set only when `enforceable` is false — names the term the model has no
   *  word for, so the drawer can say which of type/property/entity failed. */
  inertReason: z.string().nullable(),
});
export type SavedCompetencyQuestion = z.infer<typeof SavedCompetencyQuestionSchema>;

export const CompetencyQuestionsResponseSchema = z.object({
  questions: z.array(SavedCompetencyQuestionSchema),
});
export type CompetencyQuestionsResponse = z.infer<
  typeof CompetencyQuestionsResponseSchema
>;

export const CqResultSchema = z.object({
  id: z.string(),
  question: z.string(),
  passed: z.boolean(),
  /** True when the question could not run at all (an unresolved term) — a
   *  question that ran and found nothing has `inert: false, passed: false`. */
  inert: z.boolean(),
  expected: z.string(),
  got: z.string(),
});
export type CqResult = z.infer<typeof CqResultSchema>;

export const RunCompetencyQuestionsResponseSchema = z.object({
  passed: z.number().int(),
  total: z.number().int(),
  results: z.array(CqResultSchema),
});
export type RunCompetencyQuestionsResponse = z.infer<
  typeof RunCompetencyQuestionsResponseSchema
>;
