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
// ORDER BY started_at (P5-additive, byte-compatible): with exactly one seeded
// in_progress/complete row (the only case that existed before the session engine)
// this changes nothing. Once real sessions can be in_progress or complete
// alongside the seed, LIMIT 1 needs a deterministic winner — the oldest, so the
// seeded demo row keeps answering this frozen slice and a real session is read
// through GET /interviews/sessions/{id} instead (src/app/api/v1/interviews/sessions).
const SESSION = `(
  SELECT jsonb_build_object(
    'interviewId', s.id,
    'transcript', (SELECT jsonb_agg(jsonb_build_object('who', u.speaker, 'text', u.text)
                                    ORDER BY u.seq)
                   FROM interview_utterance u WHERE u.session_id = s.id)
  )
  FROM interview_session s WHERE s.status = 'in_progress' ORDER BY s.started_at LIMIT 1)`;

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

/* ── P5 additive: the live session engine's store (src/lib/interviews/engine.ts) ──
 * Everything below is new surface for POST /interviews/sessions/**. Nothing above
 * this line changes shape.
 */
import { randomUUID } from "node:crypto";

import type { Technique } from "../schemas/interviews";

export interface SessionMeta {
  id: string;
  topic: string;
  technique: Technique;
  subject: string;
  createdBy: string;
  status: "in_progress" | "abandoned" | "complete";
  proposalId: string | null;
}

export interface UtteranceRow {
  id: string;
  ref: string;
  speaker: "ai" | "sme";
  text: string;
}

export interface ClaimPayload {
  subject: string;
  predicate: string;
  object: string;
  kind: string;
}

export interface ClaimRow {
  id: string;
  sessionId: string;
  utteranceId: string;
  utteranceRef: string;
  text: string;
  confidence: number;
  technique: string;
  status: "pending" | "confirmed" | "rejected";
  note: string | null;
  payload: ClaimPayload;
}

export async function createSession(
  x: Executor,
  session: { topic: string; technique: Technique; subject: string; createdBy: string },
): Promise<SessionMeta> {
  const id = randomUUID();
  await x.query(
    `INSERT INTO interview_session (id, subject_id, technique, created_by, topic)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, session.subject, session.technique, session.createdBy, session.topic],
  );
  return {
    id,
    topic: session.topic,
    technique: session.technique,
    subject: session.subject,
    createdBy: session.createdBy,
    status: "in_progress",
    proposalId: null,
  };
}

export async function getSessionMeta(
  x: Executor,
  sessionId: string,
): Promise<SessionMeta | null> {
  const { rows } = await x.query<{
    id: string;
    topic: string | null;
    technique: Technique;
    subject_id: string;
    created_by: string;
    status: "in_progress" | "abandoned" | "complete";
    proposal_id: string | null;
  }>(
    `SELECT id, topic, technique, subject_id, created_by, status, proposal_id
     FROM interview_session WHERE id = $1`,
    [sessionId],
  );
  if (rows.length === 0) return null;
  const row = rows[0];
  return {
    id: row.id,
    topic: row.topic ?? "",
    technique: row.technique,
    subject: row.subject_id,
    createdBy: row.created_by,
    status: row.status,
    proposalId: row.proposal_id,
  };
}

export async function setSessionProposal(
  x: Executor,
  sessionId: string,
  proposalId: string,
): Promise<void> {
  await x.query(`UPDATE interview_session SET proposal_id = $2 WHERE id = $1`, [
    sessionId,
    proposalId,
  ]);
}

export async function completeSession(x: Executor, sessionId: string): Promise<void> {
  await x.query(
    `UPDATE interview_session SET status = 'complete', ended_at = now() WHERE id = $1`,
    [sessionId],
  );
}

/** Next transcript ref: 'b1', 'b2', ... — 'b' for "beat", matches the seed data's style. */
async function nextRef(x: Executor, sessionId: string): Promise<string> {
  const { rows } = await x.query<{ seq: number }>(
    `SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM interview_utterance WHERE session_id = $1`,
    [sessionId],
  );
  return `b${String(rows[0].seq)}`;
}

export async function appendUtterance(
  x: Executor,
  sessionId: string,
  speaker: "ai" | "sme",
  text: string,
): Promise<UtteranceRow> {
  const ref = await nextRef(x, sessionId);
  const { rows } = await x.query<{ id: string }>(
    `INSERT INTO interview_utterance (session_id, seq, speaker, text, ref)
     VALUES ($1, (SELECT COALESCE(MAX(seq), 0) + 1 FROM interview_utterance WHERE session_id = $1), $2, $3, $4)
     RETURNING id::text AS id`,
    [sessionId, speaker, text, ref],
  );
  return { id: rows[0].id, ref, speaker, text };
}

export async function listUtterances(
  x: Executor,
  sessionId: string,
): Promise<UtteranceRow[]> {
  const { rows } = await x.query<UtteranceRow>(
    `SELECT id::text AS id, ref, speaker, text
     FROM interview_utterance WHERE session_id = $1 ORDER BY seq`,
    [sessionId],
  );
  return rows;
}

/**
 * Utterances not yet cited by any claim — what a checkpoint distills. ponytail:
 * "cited by any claim" is the whole undistilled/distilled split; a claim spanning
 * several utterances isn't modelled (0012_interviews.sql's note on `payload`), so one
 * utterance_id per claim is enough to know what's left.
 */
export async function undistilledUtterances(
  x: Executor,
  sessionId: string,
): Promise<UtteranceRow[]> {
  const { rows } = await x.query<UtteranceRow>(
    `SELECT u.id::text AS id, u.ref, u.speaker, u.text
     FROM interview_utterance u
     WHERE u.session_id = $1
       AND NOT EXISTS (SELECT 1 FROM interview_claim c WHERE c.utterance_id = u.id)
     ORDER BY u.seq`,
    [sessionId],
  );
  return rows;
}

function toClaimRow(row: {
  id: string;
  session_id: string;
  utterance_id: string;
  ref: string;
  text: string;
  confidence: number;
  technique: string;
  status: "pending" | "confirmed" | "rejected";
  note: string | null;
  payload: ClaimPayload;
}): ClaimRow {
  return {
    id: row.id,
    sessionId: row.session_id,
    utteranceId: row.utterance_id,
    utteranceRef: row.ref,
    text: row.text,
    confidence: row.confidence,
    technique: row.technique,
    status: row.status,
    note: row.note,
    payload: row.payload,
  };
}

export async function insertClaim(
  x: Executor,
  sessionId: string,
  utteranceId: string,
  sentence: string,
  confidence: number,
  technique: string,
  payload: ClaimPayload,
): Promise<string> {
  const { rows } = await x.query<{ id: string }>(
    `INSERT INTO interview_claim (session_id, utterance_id, text, confidence, technique, payload, seq)
     VALUES ($1, $2, $3, $4, $5, $6,
             (SELECT COALESCE(MAX(seq), 0) + 1 FROM interview_claim WHERE session_id = $1))
     RETURNING id::text AS id`,
    [sessionId, utteranceId, sentence, confidence, technique, JSON.stringify(payload)],
  );
  return rows[0].id;
}

export async function getClaim(
  x: Executor,
  sessionId: string,
  claimId: string,
): Promise<ClaimRow | null> {
  const { rows } = await x.query(
    `SELECT c.id::text AS id, c.session_id, c.utterance_id::text AS utterance_id,
            u.ref, c.text, c.confidence, c.technique, c.status, c.note, c.payload
     FROM interview_claim c JOIN interview_utterance u ON u.id = c.utterance_id
     WHERE c.session_id = $1 AND c.id = $2`,
    [sessionId, claimId],
  );
  const row = rows[0] as Parameters<typeof toClaimRow>[0] | undefined;
  return row === undefined ? null : toClaimRow(row);
}

export async function claimsForSession(
  x: Executor,
  sessionId: string,
): Promise<ClaimRow[]> {
  const { rows } = await x.query(
    `SELECT c.id::text AS id, c.session_id, c.utterance_id::text AS utterance_id,
            u.ref, c.text, c.confidence, c.technique, c.status, c.note, c.payload
     FROM interview_claim c JOIN interview_utterance u ON u.id = c.utterance_id
     WHERE c.session_id = $1 ORDER BY c.seq`,
    [sessionId],
  );
  return (rows as Parameters<typeof toClaimRow>[0][]).map(toClaimRow);
}

export async function rejectClaimRow(
  x: Executor,
  claimId: string,
  note: string,
): Promise<void> {
  await x.query(
    `UPDATE interview_claim SET status = 'rejected', note = $2 WHERE id = $1`,
    [claimId, note],
  );
}

export async function confirmClaimRow(
  x: Executor,
  claimId: string,
  proposalChangeId: string,
): Promise<void> {
  await x.query(
    `UPDATE interview_claim SET status = 'confirmed', proposal_change_id = $2 WHERE id = $1`,
    [claimId, proposalChangeId],
  );
}
