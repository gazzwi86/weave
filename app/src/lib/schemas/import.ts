import { z } from "zod";

import { ChangeTagSchema, ChangeStatusSchema } from "./proposals.ts";

/**
 * One AI-derived `proposal_change` still pending review, wherever it came from
 * (an ingest document today; a connector scan once one exists — see the route).
 * Carries `ProposalChangeSchema`'s own P5-additive fields (quote/confidence/status)
 * plus what Import needs to act on the row: `proposalId`+`seq` address
 * `PATCH /api/v1/proposals/{id}/changes/{seq}` (the same review endpoint Versions &
 * changes uses), `filename` names the source document.
 */
export const ImportQueueItemSchema = z.object({
  proposalId: z.string(),
  seq: z.number().int(),
  filename: z.string(),
  entity: z.string(),
  kind: z.string(),
  tag: ChangeTagSchema,
  note: z.string(),
  quote: z.string().optional(),
  confidence: z.number().min(0).max(1).optional(),
  status: ChangeStatusSchema.optional(),
});
export type ImportQueueItem = z.infer<typeof ImportQueueItemSchema>;

/** Import screen's "In review" slice. */
export const ImportResponseSchema = z.object({
  items: z.array(ImportQueueItemSchema),
});
export type ImportResponse = z.infer<typeof ImportResponseSchema>;

/**
 * POST /api/v1/import/rdf body (Phase 8, axioms-and-reasoner.md §19.11). `filename`'s
 * extension picks the parser (.ttl/.nt/.rdf/.owl); `text` is the file verbatim —
 * upload only, no remote fetch (non-goal).
 */
export const RdfImportRequestSchema = z.object({
  filename: z.string().min(1),
  text: z.string().min(1),
});
export type RdfImportRequest = z.infer<typeof RdfImportRequestSchema>;

/** Mirrors `RdfImportResult` (`lib/import/rdf.ts`) — the openapi/contract half. */
export const RdfImportResultSchema = z.object({
  proposalId: z.string(),
  staged: z.number().int(),
  changes: z.number().int(),
  skolemised: z.number().int(),
});
export type RdfImportResult = z.infer<typeof RdfImportResultSchema>;
