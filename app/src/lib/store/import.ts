/**
 * The Import screen's "In review" queue (.SPEC.md §10 P5 Ingest): every AI-derived
 * `proposal_change` still `pending`, across every `ingest_document` that staged it.
 *
 * Deliberately bypasses the `@/lib/store` barrel, same as `./ingest.ts` right beside
 * it: there is no seed-JSON shape a fixture could stand in for "AI candidates
 * mid-review" (the fixture's proposals carry no quote/confidence rows), so the route
 * test mocks this module directly instead — see
 * `../../app/api/v1/import/route.test.ts` and `ingest/documents/route.test.ts` for
 * the precedent.
 */
import { getPool, type Executor } from "../db/pool";
import type { ImportResponse } from "../schemas/import";

// `c.payload ? 'quote'` is the AI-derived marker (manual changes never set it) —
// the same test proposals.ts's own CHANGES query relies on via jsonb_strip_nulls.
const IMPORT_QUEUE_SQL = `
  SELECT jsonb_build_object(
    'items', COALESCE(jsonb_agg(jsonb_build_object(
      'proposalId', c.proposal_id, 'seq', c.seq, 'filename', d.filename,
      'entity', c.payload->>'entity', 'kind', c.payload->>'kind',
      'tag', c.payload->>'tag', 'note', c.payload->>'note', 'reviewed', c.reviewed,
      'quote', c.payload->>'quote', 'confidence', (c.payload->>'confidence')::float8,
      'status', c.status
    ) ORDER BY d.created_at DESC, c.seq), '[]'::jsonb)
  ) AS slice
  FROM proposal_change c
  JOIN ingest_document d ON d.proposal_id = c.proposal_id
  WHERE c.status = 'pending' AND c.payload ? 'quote'`;

export async function importQueueSlice(x: Executor = getPool()): Promise<ImportResponse> {
  const { rows } = await x.query<{ slice: ImportResponse }>(IMPORT_QUEUE_SQL);
  return rows[0].slice;
}
