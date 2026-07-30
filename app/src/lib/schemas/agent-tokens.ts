import { z } from "zod";

/** POST /api/v1/agent-tokens body — the only input the caller supplies. */
export const NewAgentTokenSchema = z.object({
  label: z.string().min(1).max(200),
});
export type NewAgentToken = z.infer<typeof NewAgentTokenSchema>;

/**
 * POST /api/v1/agent-tokens response. `token` is the plaintext `wvat_...` value —
 * shown exactly once, at mint. Never re-sent by GET.
 */
export const MintedAgentTokenSchema = z.object({
  id: z.string(),
  label: z.string(),
  token: z.string().describe("The plaintext bearer token — shown once, never again"),
});
export type MintedAgentToken = z.infer<typeof MintedAgentTokenSchema>;

/** GET /api/v1/agent-tokens row — never the hash, never the plaintext. */
export const AgentTokenSchema = z.object({
  id: z.string(),
  label: z.string(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
  revoked: z.boolean(),
});
export type AgentToken = z.infer<typeof AgentTokenSchema>;

export const AgentTokensResponseSchema = z.array(AgentTokenSchema);
