import { z } from "zod";

export const InterviewGoalSchema = z.enum([
  "new-domain",
  "process",
  "rationale",
  "risks",
  "glossary",
  "validation",
]);

export const InterviewStatusSchema = z.enum(["draft", "sent", "in progress", "complete"]);

export const InterviewRequestSchema = z.object({
  id: z.string(),
  topic: z.string(),
  goal: InterviewGoalSchema,
  status: InterviewStatusSchema,
  smes: z.array(z.string()),
  claims: z
    .number()
    .int()
    .describe(
      "Claim count extracted so far — 0 until complete. Authored list-badge total; " +
        "may exceed results.claims.length for the one interview with a full results " +
        "detail (par-owner: 8 here vs 6 shown), same way act-013's PROV `generated` " +
        "count doesn't match the shipped claims array. Not derivable from `results` " +
        "for the other three requests (no results detail exists yet), so it stays a " +
        "mock-authored number rather than a computed one.",
    ),
  technique: z
    .array(z.string())
    .describe("Interview techniques in play, e.g. 'Laddering'"),
  when: z.string(),
});
export type InterviewRequest = z.infer<typeof InterviewRequestSchema>;

export const SessionMessageSchema = z.object({
  who: z.enum(["ai", "sme"]),
  text: z.string(),
});

export const ResultUtteranceSchema = z.object({
  id: z.string().describe("Utterance id referenced by claims/conflict, e.g. 'b5'"),
  who: z.string().describe("'ai' or the SME's name"),
  text: z.string(),
});

export const ClaimMutationSchema = z.object({
  tag: z.enum(["ADD", "MOD"]),
  label: z.string(),
});

export const ClaimSchema = z.object({
  text: z.string(),
  confidence: z.number().int().min(0).max(100),
  technique: z.string(),
  utterance: z
    .string()
    .describe("Id of the transcript utterance this claim was extracted from"),
  mutation: ClaimMutationSchema.optional().describe(
    "Staged model change this claim proposes",
  ),
  wikiDraft: z
    .string()
    .optional()
    .describe("Wiki page title this claim would draft/support"),
});
export type Claim = z.infer<typeof ClaimSchema>;

export const ConflictOptionSchema = z.object({
  who: z.string(),
  claim: z.string(),
  utterance: z.string().describe("Id of the transcript utterance backing this side"),
});

export const ConflictSchema = z.object({
  question: z.string(),
  options: z.array(ConflictOptionSchema).length(2),
});

export const InterviewsResponseSchema = z.object({
  requests: z.array(InterviewRequestSchema),
  session: z.object({
    interviewId: z.string(),
    transcript: z.array(SessionMessageSchema),
  }),
  results: z.object({
    interviewId: z.string(),
    transcript: z.array(ResultUtteranceSchema),
    claims: z.array(ClaimSchema),
    conflict: ConflictSchema,
  }),
});
export type InterviewsResponse = z.infer<typeof InterviewsResponseSchema>;
