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

/**
 * `/ask` answers `text/event-stream`, not JSON: on a local model the generation
 * alone takes 10–120s, so the query has to appear as it is written rather than
 * after. `AskResponse` above is unchanged — it is now the payload of the
 * terminal `result` event instead of the whole body.
 *
 * The events, in order:
 *
 * - `phase` — where the shallow generate → run → one-repair loop has got to.
 *   `attempt` is 1 for the first pass and 2 for the repair, so a client can
 *   tell a re-generation from a continuation and reset its buffer.
 * - `token` — one increment of the model's reply. `kind: "reasoning"` is
 *   thinking, never part of the query; `kind: "text"` concatenated across an
 *   attempt is the raw generation, fences and all (the server unfences it
 *   itself for the `result` event, so a client showing tokens is showing
 *   progress, not the final query).
 * - `tool` — the model reached into the graph. `phase: "call"` when it asked
 *   (with `detail` naming the argument, e.g. `query: refund`), `"result"` when
 *   the answer came back, `"error"` when the tool refused or threw. ADDED after
 *   the first contract, and additive on purpose: the prompts now declare their
 *   own graph tools (`tools:` frontmatter), so a model can spend twenty seconds
 *   in lookups emitting no `token` at all, and a client with nothing to show
 *   would put the user back in front of a hung-looking button. A client that
 *   ignores `tool` events behaves exactly as it did before — no field moved and
 *   no event was renamed.
 * - `result` — terminal on success: the full `AskResponse`.
 * - `error` — terminal on failure. `recoverable: true` marks the workspace
 *   configuration family (no key connected, budget spent, no model serving the
 *   tier, an empty reply) — the same set that used to answer 400 problem+json;
 *   anything else is a server fault.
 *
 * Exactly one of `result` or `error` arrives, and the stream closes after it.
 */
export const AskPhaseEventSchema = z.object({
  phase: z.enum(["generating", "running", "repairing"]),
  attempt: z.union([z.literal(1), z.literal(2)]),
});
export type AskPhaseEvent = z.infer<typeof AskPhaseEventSchema>;

export const AskTokenEventSchema = z.object({
  kind: z.enum(["text", "reasoning"]),
  text: z.string(),
});
export type AskTokenEvent = z.infer<typeof AskTokenEventSchema>;

/**
 * One graph-tool step, as the UI sees it. Mirrors `ToolActivity` in
 * `@/lib/ai/complete` — that is the transport shape, this is the wire shape, the
 * same split `AskTokenEventSchema` makes against `StreamChunk`.
 *
 * `detail` is a short human phrase, never the tool's payload: the payload is
 * thousands of characters headed back into the model's context, and a progress
 * line is not where it belongs.
 */
export const AskToolEventSchema = z.object({
  name: z.string().describe("The registry tool name, e.g. 'search'"),
  phase: z.enum(["call", "result", "error"]),
  detail: z.string().optional().describe("The argument, or the refusal"),
});
export type AskToolEvent = z.infer<typeof AskToolEventSchema>;

export const AskErrorEventSchema = z.object({
  message: z.string(),
  recoverable: z
    .boolean()
    .optional()
    .describe("True when a workspace setting fixes it, rather than a server fault"),
});
export type AskErrorEvent = z.infer<typeof AskErrorEventSchema>;

/** POST /api/v1/models-config/key — Owner-only BYO-key management (§10 P5).
 * `apiKey` omitted connects WITHOUT a key — allowed only for base-URL providers
 * (Ollama, gateways), where the endpoint itself is the credential boundary. */
export const SetKeyRequestSchema = z.object({
  provider: z.string().min(1),
  apiKey: z
    .string()
    .min(8)
    .nullable()
    .optional()
    .describe("null disconnects; omitted connects keyless (base-URL providers only)"),
  baseUrl: z
    .url()
    .optional()
    .describe("Overrides the provider's stored base URL on connect"),
});
export type SetKeyRequest = z.infer<typeof SetKeyRequestSchema>;

export const SetKeyResponseSchema = z.object({
  provider: z.string(),
  status: z.enum(["connected", "available"]),
  modelCount: z
    .number()
    .int()
    .optional()
    .describe("How many models the connect probe listed — absent on disconnect"),
});
export type SetKeyResponse = z.infer<typeof SetKeyResponseSchema>;

/**
 * POST /api/v1/models-config/test — Owner-only, same tier as the key route (§10
 * P5). Probes the SUPPLIED key against the live provider and never persists it;
 * POST .../key stays the only key-storage path.
 */
export const TestKeyRequestSchema = z.object({
  provider: z.string().min(1),
  apiKey: z
    .string()
    .min(8)
    .optional()
    .describe("Optional for base-URL providers, which can be probed keyless"),
  baseUrl: z.url().optional().describe("Probe this endpoint instead of the stored one"),
});
export type TestKeyRequest = z.infer<typeof TestKeyRequestSchema>;

export const TestKeyResponseSchema = z.object({
  provider: z.string(),
  /** `not-wired`: this codebase has no SDK client for the provider yet (only
   * Anthropic does, src/lib/ai/complete.ts) — an honest non-result, not a fake pass. */
  status: z.enum(["connected", "rejected", "unreachable", "not-wired"]),
  detail: z.string(),
});
export type TestKeyResponse = z.infer<typeof TestKeyResponseSchema>;
