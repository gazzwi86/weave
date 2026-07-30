/**
 * The Ingest surface's own contract (.SPEC.md §10 MVP item 8 / .P5-HANDOFF.md).
 * `ProposalChangeSchema`/`NewChangeSchema` (proposals.ts) carry the AI-specific
 * fields (`quote`, `confidence`) additively; this file is what is Ingest-only.
 */
import { z } from "zod";

const FORMATS = ["md", "txt", "pdf", "docx"] as const;

/**
 * POST /api/v1/ingest/documents body. md/txt carry `text` directly; pdf/docx carry
 * `contentBase64` because extraction (deferred, see the route) needs the bytes, not
 * text nobody produced yet. The format is derived from the filename extension, not a
 * separate field — one source of truth for "what kind of file is this".
 */
export const UploadDocumentSchema = z.union([
  z.object({ filename: z.string().min(1), text: z.string().min(1) }),
  z.object({ filename: z.string().min(1), contentBase64: z.string().min(1) }),
]);
export type UploadDocument = z.infer<typeof UploadDocumentSchema>;

export const IngestStatusSchema = z.enum([
  "pending",
  "extracting",
  "done",
  "failed",
  "unsupported-format-yet",
]);
export type IngestStatus = z.infer<typeof IngestStatusSchema>;

export const IngestDocumentSchema = z.object({
  id: z.string(),
  filename: z.string(),
  format: z.enum(FORMATS),
  status: IngestStatusSchema,
  error: z.string().nullable(),
  proposalId: z.string().nullable(),
  createdAt: z.string(),
  // Derived in the same query that lists the row (never stored) — the review-budget
  // counts a Steward reads before opening the proposal itself.
  counts: z.object({
    pending: z.number().int(),
    accepted: z.number().int(),
    rejected: z.number().int(),
  }),
});
export type IngestDocument = z.infer<typeof IngestDocumentSchema>;

export const IngestDocumentsResponseSchema = z.object({
  documents: z.array(IngestDocumentSchema),
});
export type IngestDocumentsResponse = z.infer<typeof IngestDocumentsResponseSchema>;
