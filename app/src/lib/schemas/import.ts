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
  reviewed: z.boolean(),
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
