import { z } from "zod";

import { QueryResponseSchema } from "./query.ts";

/**
 * POST /api/v1/ask — the §5 Query surface's plain-language half: NL→SPARQL with
 * the generated query inspectable, one automatic repair, and honest empties
 * (P5 decisions, 2026-07-30). Executes on the same guarded read-only path as
 * POST /query.
 */
export const AskRequestSchema = z.object({
  question: z.string().min(1).max(2000),
});
export type AskRequest = z.infer<typeof AskRequestSchema>;

export const AskResponseSchema = z.object({
  sparql: z.string().describe("The generated query — always shown, always inspectable"),
  repaired: z
    .boolean()
    .describe("True when the first query failed and the one repair attempt ran"),
  result: QueryResponseSchema.optional().describe("Absent when generation failed"),
  note: z
    .string()
    .optional()
    .describe(
      "Honest-empty explanation ('the model has no data on X') or the engine error when the query could not run",
    ),
});
export type AskResponse = z.infer<typeof AskResponseSchema>;

/** POST /api/v1/models-config/key — Owner-only BYO-key management (§10 P5). */
export const SetKeyRequestSchema = z.object({
  provider: z.string().min(1),
  apiKey: z.string().min(8).nullable().describe("null disconnects the provider"),
});
export type SetKeyRequest = z.infer<typeof SetKeyRequestSchema>;

export const SetKeyResponseSchema = z.object({
  provider: z.string(),
  status: z.enum(["connected", "available"]),
});
export type SetKeyResponse = z.infer<typeof SetKeyResponseSchema>;

/**
 * POST /api/v1/models-config/test — Owner-only, same tier as the key route (§10
 * P5). Probes the SUPPLIED key against the live provider and never persists it;
 * POST .../key stays the only key-storage path.
 */
export const TestKeyRequestSchema = z.object({
  provider: z.string().min(1),
  apiKey: z.string().min(8),
});
export type TestKeyRequest = z.infer<typeof TestKeyRequestSchema>;

export const TestKeyResponseSchema = z.object({
  provider: z.string(),
  /** `not-wired`: this codebase has no SDK client for the provider yet (only
   * Anthropic does, src/lib/ai/anthropic.ts) — an honest non-result, not a fake pass. */
  status: z.enum(["connected", "rejected", "unreachable", "not-wired"]),
  detail: z.string(),
});
export type TestKeyResponse = z.infer<typeof TestKeyResponseSchema>;
