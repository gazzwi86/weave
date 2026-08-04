import { z } from "zod";

import { NewChangeSchema } from "./proposals.ts";

/**
 * Insights: an AI advisor over the whole corpus (decided 2026-07-31). Code gathers
 * bounded evidence from the graph, the wiki, ingested documents and interview claims;
 * a model turns that evidence into advisory cards. A card is advice with citations,
 * never a change — promotion stages `card.change` through
 * POST /api/v1/proposals/\{id\}/changes, which is where review, RBAC and provenance
 * already live (.SPEC.md §4: nothing AI-derived merges itself).
 */

export const InsightCitationSourceSchema = z.enum([
  "entity",
  "wiki",
  "document",
  "claim",
]);
export type InsightCitationSource = z.infer<typeof InsightCitationSourceSchema>;

export const InsightCitationSchema = z.object({
  source: InsightCitationSourceSchema,
  ref: z
    .string()
    .describe("Entity IRI, wiki page path, document id or interview claim id"),
  label: z.string().describe("What the reader sees instead of the raw ref"),
});
export type InsightCitation = z.infer<typeof InsightCitationSchema>;

export const InsightCardKindSchema = z.enum([
  "suggested-link",
  "new-entity",
  "structure",
  "description-gap",
]);
export type InsightCardKind = z.infer<typeof InsightCardKindSchema>;

export const InsightCardSchema = z.object({
  id: z.string(),
  kind: InsightCardKindSchema,
  title: z.string().describe("The suggestion, in one line"),
  rationale: z.string().describe("Why the evidence supports the suggestion"),
  citations: z.array(InsightCitationSchema),
  change: NewChangeSchema.nullable().describe(
    "The change a human may stage from this card, or null for advice only",
  ),
});
export type InsightCard = z.infer<typeof InsightCardSchema>;

/**
 * 'degraded' means the run gathered evidence but the model layer could not
 * answer — no key, wrong tier, timeout, empty output or a budget hard stop.
 * Which one is `failureReason`, not the status.
 */
export const InsightRunStatusSchema = z.enum(["running", "done", "degraded"]);
export type InsightRunStatus = z.infer<typeof InsightRunStatusSchema>;

export const InsightRunSchema = z.object({
  id: z.string(),
  requestedBy: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  status: InsightRunStatusSchema,
  /** The caught error's message for a 'degraded' run; `null` otherwise, and for
   * any run recorded before this column existed. */
  failureReason: z.string().nullable(),
  cards: z.array(InsightCardSchema),
});
export type InsightRun = z.infer<typeof InsightRunSchema>;

/** POST /api/v1/insights response — the run is enqueued, not yet finished. */
export const InsightRunEnqueuedSchema = z.object({ id: z.string() });
export type InsightRunEnqueued = z.infer<typeof InsightRunEnqueuedSchema>;

/**
 * GET /api/v1/insights response — the cached latest run, or `run: null` before the
 * first one. The screen derives staleness from `startedAt`, so no server-side
 * "stale" flag exists to disagree with the clock.
 */
export const InsightsResponseSchema = z.object({ run: InsightRunSchema.nullable() });
export type InsightsResponse = z.infer<typeof InsightsResponseSchema>;
