/**
 * Versions & changes slice. A proposal is a branch (its named graph) plus the
 * discriminated `proposal_change` rows §7 keeps them in; the display shape of a
 * change rides in that table's `payload`, which is why this reads jsonb members
 * rather than columns.
 */
import { getPool, withTransaction, type Executor } from "../db/pool";
import type { Proposal, ProposalChange, ProposalsResponse } from "../schemas/proposals";

const CHANGES = `(
  SELECT jsonb_agg(jsonb_build_object(
           'entity', c.payload->>'entity', 'kind', c.payload->>'kind',
           'tag', c.payload->>'tag', 'note', c.payload->>'note', 'reviewed', c.reviewed
         ) ORDER BY c.seq)
  FROM proposal_change c WHERE c.proposal_id = p.id)`;

const CONFLICTS = `(
  SELECT jsonb_agg(jsonb_build_object(
           'question', k.question,
           'options', (SELECT jsonb_agg(jsonb_build_object('label', o.label, 'source', o.source)
                                        ORDER BY o.ix)
                       FROM proposal_conflict_option o WHERE o.conflict_id = k.id),
           'pick', (SELECT o.ix FROM proposal_conflict_option o
                    WHERE o.conflict_id = k.id AND o.is_picked)
         ) ORDER BY k.seq)
  FROM proposal_conflict k WHERE k.proposal_id = p.id)`;

// `mergedOn` is absent (not null) on an unmerged proposal, so it is stripped; `pick`
// IS nullable in the contract, so the conflicts above are built outside the strip.
const PROPOSAL = `jsonb_strip_nulls(jsonb_build_object(
    'id', p.id, 'name', p.title, 'status', p.status, 'owner', p.author_id,
    'opened', p.opened_label, 'mergedOn', p.merged_label, 'intent', p.intent,
    'approvals', p.reported_approvals
  )) || jsonb_build_object(
    'changes', COALESCE(${CHANGES}, '[]'::jsonb),
    'conflicts', COALESCE(${CONFLICTS}, '[]'::jsonb)
  )`;

const DIFFS = `(
  SELECT jsonb_object_agg(v.version_id, jsonb_build_object(
    'label', v.label,
    'groups', (
      SELECT jsonb_agg(g.grp ORDER BY g.seq)
      FROM (
        SELECT l.subject, l.provenance, min(l.seq) AS seq,
               jsonb_build_object(
                 'subject', l.subject, 'provenance', l.provenance,
                 'triples', jsonb_agg(jsonb_build_object('op', l.op, 'text', l.text) ORDER BY l.seq)
               ) AS grp
        FROM version_diff_line l
        WHERE l.version_id = v.version_id
        GROUP BY l.subject, l.provenance) g)
  ))
  FROM version_diff v)`;

const PROPOSALS_SQL = `
  SELECT jsonb_build_object(
    'currentVersion', (SELECT id FROM model_version WHERE is_current),
    'versions', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                   'id', id, 'publishedAt', published_at_label,
                   'by', published_by, 'current', is_current) ORDER BY id DESC)
                 FROM model_version), '[]'::jsonb),
    'proposals', COALESCE((SELECT jsonb_agg(${PROPOSAL} ORDER BY p.created_at DESC, p.id)
                 FROM proposal p), '[]'::jsonb),
    'tripleDiffs', COALESCE(${DIFFS}, '{}'::jsonb)
  ) AS slice`;

export async function proposalsSlice(
  x: Executor = getPool(),
): Promise<ProposalsResponse> {
  const { rows } = await x.query<{ slice: ProposalsResponse }>(PROPOSALS_SQL);
  return rows[0].slice;
}

const PROPOSAL_SQL = `SELECT ${PROPOSAL} AS proposal FROM proposal p WHERE p.id = $1`;

/** `null` when there is no such proposal — the route turns that into a 404. */
export async function findProposal(
  id: string,
  x: Executor = getPool(),
): Promise<Proposal | null> {
  const { rows } = await x.query<{ proposal: Proposal }>(PROPOSAL_SQL, [id]);
  return rows[0]?.proposal ?? null;
}

// seq is (proposal_id, seq) UNIQUE, so the next one comes off the rows themselves —
// a stored counter would be a second source of truth for "how many changes" (§4).
const ADD_CHANGE_SQL = `
  INSERT INTO proposal_change (proposal_id, seq, actor_id, kind, payload, reviewed)
  SELECT p.id,
         COALESCE((SELECT max(c.seq) + 1 FROM proposal_change c WHERE c.proposal_id = p.id), 0),
         p.author_id,
         CASE $2::text WHEN 'DEL' THEN 'QUAD_DEL' WHEN 'PAGE' THEN 'PAGE_UPSERT' ELSE 'QUAD_ADD' END,
         jsonb_build_object('entity', $3::text, 'kind', $4::text, 'tag', $2::text, 'note', $5::text),
         false
  FROM proposal p WHERE p.id = $1
  RETURNING jsonb_build_object(
    'entity', payload->>'entity', 'kind', payload->>'kind',
    'tag', payload->>'tag', 'note', payload->>'note', 'reviewed', reviewed) AS change`;

/**
 * Stages one change on a proposal branch. The caller has already refused a merged
 * proposal; a proposal that vanished in between simply inserts no row.
 */
export async function addProposalChange(
  id: string,
  change: Omit<ProposalChange, "reviewed">,
): Promise<ProposalChange | null> {
  return withTransaction(async (tx) => {
    const { rows } = await tx.query<{ change: ProposalChange }>(ADD_CHANGE_SQL, [
      id,
      change.tag,
      change.entity,
      change.kind,
      change.note,
    ]);
    return rows[0]?.change ?? null;
  });
}
