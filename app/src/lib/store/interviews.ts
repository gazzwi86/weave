/**
 * Interviews slice: the requests list, the live session's transcript, and the one
 * completed session's results (transcript, claims, the conflict two SMEs left).
 *
 * A claim's `utterance` is the transcript-local ref ('b5') the UI scrolls to, so the
 * FK to `interview_utterance` is resolved back to that ref here — .SPEC.md §4's rule
 * that every claim names the sentence it came from is only useful if the response
 * carries the pointer.
 */
import { getPool, type Executor } from "../db/pool";
import type { InterviewsResponse } from "../schemas/interviews";

const REQUESTS = `(
  SELECT jsonb_agg(jsonb_build_object(
    'id', r.id, 'topic', r.topic, 'goal', r.goal, 'status', r.status,
    'smes', (SELECT jsonb_agg(s.sme ORDER BY s.sme) FROM interview_request_sme s
             WHERE s.request_id = r.id),
    'claims', r.reported_claims,
    'technique', (SELECT jsonb_agg(t.technique ORDER BY t.technique)
                  FROM interview_request_technique t WHERE t.request_id = r.id),
    'when', r.when_label
  ) ORDER BY r.id)
  FROM interview_request r)`;

// The live session's transcript has no refs (nothing cites it yet), so it is the
// speaker side plus the text — exactly SessionMessageSchema.
const SESSION = `(
  SELECT jsonb_build_object(
    'interviewId', s.id,
    'transcript', (SELECT jsonb_agg(jsonb_build_object('who', u.speaker, 'text', u.text)
                                    ORDER BY u.seq)
                   FROM interview_utterance u WHERE u.session_id = s.id)
  )
  FROM interview_session s WHERE s.status = 'in_progress' LIMIT 1)`;

const RESULTS = `(
  SELECT jsonb_build_object(
    'interviewId', s.id,
    'transcript', (
      SELECT jsonb_agg(jsonb_build_object(
               'id', u.ref, 'who', COALESCE(u.speaker_name, u.speaker), 'text', u.text
             ) ORDER BY u.seq)
      FROM interview_utterance u WHERE u.session_id = s.id),
    'claims', (
      SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'text', c.text,
               -- stored as the 0-1 fraction a confidence is; the API talks percent
               'confidence', round(c.confidence::numeric * 100)::int,
               'technique', c.technique,
               'utterance', u.ref,
               'mutation', CASE WHEN c.mutation_tag IS NULL THEN NULL
                           ELSE jsonb_build_object('tag', c.mutation_tag, 'label', c.mutation_label) END,
               'wikiDraft', c.wiki_draft
             )) ORDER BY c.seq)
      FROM interview_claim c JOIN interview_utterance u ON u.id = c.utterance_id
      WHERE c.session_id = s.id),
    'conflict', (
      SELECT jsonb_build_object(
        'question', k.question,
        'options', (SELECT jsonb_agg(jsonb_build_object(
                             'who', o.who, 'claim', o.claim, 'utterance', ou.ref) ORDER BY o.ix)
                    FROM interview_conflict_option o
                    JOIN interview_utterance ou ON ou.id = o.utterance_id
                    WHERE o.conflict_id = k.id))
      FROM interview_conflict k WHERE k.session_id = s.id ORDER BY k.seq LIMIT 1)
  )
  FROM interview_session s WHERE s.status = 'complete' LIMIT 1)`;

const INTERVIEWS_SQL = `
  SELECT jsonb_build_object(
    'requests', COALESCE(${REQUESTS}, '[]'::jsonb),
    'session', ${SESSION},
    'results', ${RESULTS}
  ) AS slice`;

export async function interviewsSlice(
  x: Executor = getPool(),
): Promise<InterviewsResponse> {
  const { rows } = await x.query<{ slice: InterviewsResponse }>(INTERVIEWS_SQL);
  return rows[0].slice;
}
