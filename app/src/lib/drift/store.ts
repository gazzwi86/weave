/**
 * `drift_run` / `drift_finding` reads and writes (migrations/0014_drift.sql).
 * Every function takes `Executor` first/last per the codebase convention, so the
 * DB-gated tests can run inside one rolled-back transaction.
 */
import { randomUUID } from "node:crypto";

import { getPool, type Executor } from "../db/pool";

import type { DriftFinding, DriftRun, DriftRunStatus } from "../schemas/drift";
import type { ContradictionFinding } from "./contradictions";
import type { MechanicalFinding } from "./checks";

/** Inserts a new run row in `running` status and returns its id. */
export async function startRun(
  requestedBy: string,
  x: Executor = getPool(),
): Promise<string> {
  const id = randomUUID();
  await x.query(
    `INSERT INTO drift_run (id, requested_by, status) VALUES ($1, $2, 'running')`,
    [id, requestedBy],
  );
  return id;
}

/** The name that queued a run — job.ts resolves it back to a live principal
 * at run time (`resolvePrincipalForUser`), never carrying a stale one in the
 * job payload. */
export async function runRequestedBy(
  runId: string,
  x: Executor = getPool(),
): Promise<string | null> {
  const { rows } = await x.query<{ requested_by: string }>(
    `SELECT requested_by FROM drift_run WHERE id = $1`,
    [runId],
  );
  return rows.at(0)?.requested_by ?? null;
}

/**
 * Writes findings and marks the run finished. `status` is 'done' or 'degraded'.
 * `reason` is `null` for a 'done' run and the failure reason (already sanitized
 * by runFailureReason) for a 'degraded' one — the UI's fallback for an older run
 * that predates this column.
 */
export async function finishRun(
  runId: string,
  status: Extract<DriftRunStatus, "done" | "degraded">,
  findings: readonly (MechanicalFinding | ContradictionFinding)[],
  reason: string | null,
  x: Executor = getPool(),
): Promise<void> {
  for (const f of findings) {
    await x.query(
      `INSERT INTO drift_finding (id, run_id, kind, subject_iri, detail, quote, wiki_path, sentence)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        randomUUID(),
        runId,
        f.kind,
        f.subjectIri,
        f.detail,
        "quote" in f ? f.quote : null,
        "wikiPath" in f ? f.wikiPath : null,
        f.sentence,
      ],
    );
  }
  await x.query(
    `UPDATE drift_run SET status = $2, finished_at = now(), failure_reason = $3
     WHERE id = $1`,
    [runId, status, reason],
  );
}

const RUN_ROW = `
  SELECT r.id, r.requested_by AS "requestedBy", r.started_at AS "startedAt",
         r.finished_at AS "finishedAt", r.status, r.failure_reason AS "failureReason",
         COALESCE(f.findings, '[]'::jsonb) AS findings
  FROM drift_run r
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object(
             'id', d.id, 'kind', d.kind, 'subjectIri', d.subject_iri,
             'detail', d.detail, 'quote', d.quote, 'wikiPath', d.wiki_path,
             'sentence', d.sentence, 'dismissedAt', d.dismissed_at
           ) ORDER BY d.id) AS findings
    FROM drift_finding d WHERE d.run_id = r.id
  ) f ON true`;

/** Most recent runs first, each carrying its findings (counts derive from the array). */
export async function listRuns(limit = 5, x: Executor = getPool()): Promise<DriftRun[]> {
  const { rows } = await x.query<DriftRun>(
    `${RUN_ROW} ORDER BY r.started_at DESC LIMIT $1`,
    [limit],
  );
  return rows;
}

/** `null` when no finding has that id — the route turns that into a 404. */
export async function dismissFinding(
  id: string,
  x: Executor = getPool(),
): Promise<DriftFinding | null> {
  const { rows } = await x.query<{
    id: string;
    kind: string;
    subjectIri: string;
    detail: string;
    quote: string | null;
    wikiPath: string | null;
    sentence: string | null;
    dismissedAt: string | null;
  }>(
    `UPDATE drift_finding SET dismissed_at = COALESCE(dismissed_at, now()) WHERE id = $1
     RETURNING id, kind, subject_iri AS "subjectIri", detail, quote, wiki_path AS "wikiPath",
               sentence, dismissed_at AS "dismissedAt"`,
    [id],
  );
  return (rows[0] as DriftFinding | undefined) ?? null;
}
