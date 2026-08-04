import { z } from "zod";

/**
 * One `weave:Task`'s operation-policy: the five `weave:*` predicates an agent
 * reads before it acts — "may I run this unsupervised, who do I escalate to,
 * and in what window" (plan §19.4, Phase 2b). Null means unset; this never
 * invents a default.
 */
export const OperationPolicyRowSchema = z.object({
  iri: z.string(),
  label: z.string(),
  agentExecutable: z.boolean().nullable(),
  humanOnly: z.boolean().nullable(),
  reason: z.string().nullable().describe("weave:humanOnlyReason"),
  escalatesTo: z.string().nullable().describe("Escalation target's IRI"),
  escalatesToLabel: z.string().nullable(),
  escalationWindow: z.string().nullable().describe("ISO 8601 duration, e.g. PT4H"),
});
export type OperationPolicyRow = z.infer<typeof OperationPolicyRowSchema>;

/** GET /api/v1/operation-policies — every seeded `weave:Task`. */
export const OperationPoliciesResponseSchema = z.array(OperationPolicyRowSchema);
