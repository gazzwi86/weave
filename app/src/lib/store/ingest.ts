/**
 * Ingest documents (.SPEC.md §10 MVP item 8 / .P5-HANDOFF.md) — uploaded text, its
 * extraction status, and the ONE proposal it batches into (P5 binding decision: one
 * reviewable proposal per source). migrations/0011_ingest.sql owns the table.
 *
 * Mirrors src/lib/store/roundtrip.test.ts's own branch-opening code for
 * `openIngestProposal`: a proposal IS a branch (its named graph) — see
 * src/lib/store/proposals.ts's header for why that row and the branch graph term
 * are minted together.
 */
import { randomUUID } from "node:crypto";

import { getPool, type Executor } from "../db/pool";
import { internTerm } from "../db/terms";

import type { IngestDocument, IngestStatus } from "../schemas/ingest";

import { iri } from "./triples";

export interface NewIngestDocument {
  filename: string;
  format: "md" | "txt" | "pdf" | "docx";
  text: string | null;
  status: IngestStatus;
  error?: string | null;
  createdBy: string;
}

/** Inserts the document row. Does NOT enqueue the extraction job — the route does. */
export async function createIngestDocument(
  doc: NewIngestDocument,
  x: Executor = getPool(),
): Promise<string> {
  const id = randomUUID();
  await x.query(
    `INSERT INTO ingest_document (id, filename, format, doc_text, status, error, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      id,
      doc.filename,
      doc.format,
      doc.text,
      doc.status,
      doc.error ?? null,
      doc.createdBy,
    ],
  );
  return id;
}

interface DocRow {
  id: string;
  filename: string;
  format: "md" | "txt" | "pdf" | "docx";
  doc_text: string | null;
  status: IngestStatus;
  error: string | null;
  proposal_id: string | null;
  created_by: string;
  created_at: string;
}

/** The raw row — the job handler needs `doc_text`, which the API response never does. */
export async function findIngestDocument(
  id: string,
  x: Executor = getPool(),
): Promise<DocRow | null> {
  const { rows } = await x.query<DocRow>(`SELECT * FROM ingest_document WHERE id = $1`, [
    id,
  ]);
  return rows[0] ?? null;
}

export async function setIngestStatus(
  id: string,
  status: IngestStatus,
  error: string | null,
  x: Executor = getPool(),
): Promise<void> {
  await x.query(`UPDATE ingest_document SET status = $2, error = $3 WHERE id = $1`, [
    id,
    status,
    error,
  ]);
}

export async function setIngestProposal(
  id: string,
  proposalId: string,
  x: Executor = getPool(),
): Promise<void> {
  await x.query(`UPDATE ingest_document SET proposal_id = $2 WHERE id = $1`, [
    id,
    proposalId,
  ]);
}

const DOCUMENT = `jsonb_build_object(
  'id', d.id, 'filename', d.filename, 'format', d.format, 'status', d.status,
  'error', d.error, 'proposalId', d.proposal_id, 'createdAt', d.created_at::text,
  'counts', jsonb_build_object(
    'pending', COALESCE(cc.pending, 0),
    'accepted', COALESCE(cc.accepted, 0),
    'rejected', COALESCE(cc.rejected, 0)
  )
)`;

// Counts are DERIVED here, never stored (.P5-HANDOFF.md's own rule for every other
// slice) — one join from proposal_change, grouped by status, per document's proposal.
const LIST_SQL = `
  SELECT ${DOCUMENT} AS document
  FROM ingest_document d
  LEFT JOIN LATERAL (
    SELECT count(*) FILTER (WHERE c.status = 'pending')  AS pending,
           count(*) FILTER (WHERE c.status = 'accepted') AS accepted,
           count(*) FILTER (WHERE c.status = 'rejected') AS rejected
    FROM proposal_change c WHERE c.proposal_id = d.proposal_id
  ) cc ON true
  ORDER BY d.created_at DESC`;

export async function listIngestDocuments(
  x: Executor = getPool(),
): Promise<IngestDocument[]> {
  const { rows } = await x.query<{ document: IngestDocument }>(LIST_SQL);
  return rows.map((r) => r.document);
}

export async function ingestDocumentSlice(
  id: string,
  x: Executor = getPool(),
): Promise<IngestDocument | null> {
  const { rows } = await x.query<{ document: IngestDocument }>(
    `SELECT ${DOCUMENT} AS document
     FROM ingest_document d
     LEFT JOIN LATERAL (
       SELECT count(*) FILTER (WHERE c.status = 'pending')  AS pending,
              count(*) FILTER (WHERE c.status = 'accepted') AS accepted,
              count(*) FILTER (WHERE c.status = 'rejected') AS rejected
       FROM proposal_change c WHERE c.proposal_id = d.proposal_id
     ) cc ON true
     WHERE d.id = $1`,
    [id],
  );
  return rows[0]?.document ?? null;
}

/**
 * Opens the ONE proposal batching a source's candidates (P5 binding decision).
 * Mints the branch graph term and the `proposal` row, same shape as
 * roundtrip.test.ts's own setup — this is the only other place that does it, now
 * that Ingest is a second caller.
 */
export async function openIngestProposal(
  x: Executor,
  documentId: string,
  filename: string,
  author: string,
): Promise<string> {
  const id = randomUUID();
  const branch = `urn:weave:branch:${id}`;
  const graphId = await internTerm(x, iri(branch));
  await x.query(
    `INSERT INTO proposal (id, graph_id, title, author_id, intent, opened_label)
     VALUES ($1, $2, $3, $4, $5, 'just now')`,
    [
      id,
      graphId,
      `Ingest: ${filename}`,
      author,
      `Extracted candidate facts from "${filename}" for review.`,
    ],
  );
  return id;
}

/**
 * Prior rejections for the SAME source, as JSON for the `rejected_claims` prompt
 * input — re-extraction must not re-propose what a Steward already said no to
 * (.SPEC.md P5 decisions, "Review budget").
 */
export async function rejectedClaimsForDocument(
  documentId: string,
  x: Executor = getPool(),
): Promise<{ entity: string; note: string; reviewNote: string | null }[]> {
  const { rows } = await x.query<{
    entity: string;
    note: string;
    review_note: string | null;
  }>(
    `SELECT c.payload->>'entity' AS entity, c.payload->>'note' AS note, c.review_note
     FROM proposal_change c
     JOIN ingest_document d ON d.proposal_id = c.proposal_id
     WHERE d.id = $1 AND c.status = 'rejected'
     ORDER BY c.seq`,
    [documentId],
  );
  return rows.map((r) => ({ entity: r.entity, note: r.note, reviewNote: r.review_note }));
}
