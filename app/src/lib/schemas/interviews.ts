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

/* ── P5 additive: the live session engine ──────────────────────────────────
 * Everything below is NEW surface (POST /interviews/sessions/**) layered on
 * top of the frozen GET contract above. None of it is registered in
 * schemas/registry.ts (see .notes-interviews.md) — that stays a hand-off
 * item, not something this file decides for the OpenAPI spec.
 */

export const TECHNIQUES = [
  "laddering",
  "teach-back",
  "critical-incident",
  "card-sort",
  "walkthrough",
] as const;
export const TechniqueSchema = z.enum(TECHNIQUES);
export type Technique = z.infer<typeof TechniqueSchema>;

/** Tuned = prompt-evaluated; experimental = untuned, and the UI must say so. */
export const EXPERIMENTAL_TECHNIQUES: ReadonlySet<Technique> = new Set([
  "critical-incident",
  "card-sort",
  "walkthrough",
]);

/** POST /interviews/sessions body. */
export const NewSessionSchema = z.object({
  topic: z.string().min(1),
  technique: TechniqueSchema,
  subject: z.string().min(1).describe("The SME being interviewed"),
});
export type NewSession = z.infer<typeof NewSessionSchema>;

/** One elicited candidate claim — the checkpoint card the SME confirms or rejects. */
export const InterviewClaimSchema = z.object({
  id: z.string(),
  sentence: z.string().describe("Rendered via renderClaimSentence — the claim card text"),
  confidence: z.number().min(0).max(1),
  band: z.enum(["High", "Medium", "Low"]).describe(">=0.8 High, >=0.5 Medium, else Low"),
  technique: z.string(),
  utterance: z.string().describe("ref of the utterance this claim quotes"),
  status: z.enum(["pending", "confirmed", "rejected"]),
  note: z.string().optional().describe("Rejection / auto-rejection reason"),
});
export type InterviewClaim = z.infer<typeof InterviewClaimSchema>;

export const SessionCreatedSchema = z.object({
  id: z.string(),
  topic: z.string(),
  technique: TechniqueSchema,
  experimental: z.boolean(),
  status: z.enum(["in_progress", "abandoned", "complete"]),
  opening: SessionMessageSchema.describe(
    "The AI's opening turn, so the UI has something to show immediately",
  ),
});
export type SessionCreated = z.infer<typeof SessionCreatedSchema>;

/** GET /interviews/sessions/\{id\} — the live session's transcript + claim cards so far. */
export const SessionDetailSchema = z.object({
  id: z.string(),
  topic: z.string(),
  technique: TechniqueSchema,
  experimental: z.boolean(),
  status: z.enum(["in_progress", "abandoned", "complete"]),
  transcript: z.array(SessionMessageSchema),
  claims: z.array(InterviewClaimSchema),
});
export type SessionDetail = z.infer<typeof SessionDetailSchema>;

/** POST /interviews/sessions/\{id\}/utterances body. */
export const NewUtteranceSchema = z.object({ text: z.string().min(1) });
export type NewUtterance = z.infer<typeof NewUtteranceSchema>;

/** POST /interviews/sessions/\{id\}/claims/\{claimId\} body. */
export const ClaimActionSchema = z.object({
  action: z.enum(["confirm", "reject"]),
  note: z.string().optional(),
});
export type ClaimAction = z.infer<typeof ClaimActionSchema>;

/** POST /interviews/sessions/\{id\}/finish response. */
export const FinishedSessionSchema = z.object({
  id: z.string(),
  status: z.literal("complete"),
  wikiDraft: z.string().nullable(),
});
export type FinishedSession = z.infer<typeof FinishedSessionSchema>;
