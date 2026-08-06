/**
 * `insight_run` / `insight_card` reads and writes (migrations/0016_insights.sql).
 * Same shape as src/lib/drift/store.ts: `Executor` last so the DB-gated tests run
 * inside one rolled-back transaction.
 */
import { randomUUID } from "node:crypto";

import { getPool, type Executor } from "../db/pool";
import type { InsightRun, InsightRunStatus } from "../schemas/insights";
import { recordActivity } from "../store/provenance";

import type { DraftCard } from "./suggest";

/** The software agent the cards are attributed to (.SPEC.md §4 provenance). */
const INSIGHTS_AGENT = "Weave agent";

/** Inserts a new run row in `running` status and returns its id. */
export async function startRun(
  requestedBy: string,
  x: Executor = getPool(),
): Promise<string> {
  const id = randomUUID();
  await x.query(
    `INSERT INTO insight_run (id, requested_by, status) VALUES ($1, $2, 'running')`,
    [id, requestedBy],
  );
  return id;
}

/** Who asked for this run, for `jobPrincipal` — both the tool-call permission
 * context and the ai_call ledger attribution (0032) resolve from this same
 * name, fresh at run time, rather than a principal frozen into the payload. */
export async function runRequestedBy(
  runId: string,
  x: Executor = getPool(),
): Promise<string | null> {
  const { rows } = await x.query<{ requested_by: string }>(
    `SELECT requested_by FROM insight_run WHERE id = $1`,
    [runId],
  );
  return rows.at(0)?.requested_by ?? null;
}

/**
 * Writes the cards, marks the run finished and appends one PROV-O activity for the
 * run. The activity is what makes a card traceable to a `prov:SoftwareAgent` acting
 * for the person who asked: the cards themselves are advice, so nothing else about
 * them reaches the graph.
 *
 * `reason` is `null` for a 'done' run and the failure reason (already sanitized by
 * runFailureReason) for a 'degraded' one — the UI's fallback for an older run that
 * predates this column.
 */
export async function finishRun(
  runId: string,
  status: Extract<InsightRunStatus, "done" | "degraded">,
  cards: readonly DraftCard[],
  reason: string | null,
  x: Executor = getPool(),
): Promise<void> {
  for (const card of cards) {
    await x.query(
      `INSERT INTO insight_card (id, run_id, kind, title, rationale, citations, change)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)`,
      [
        randomUUID(),
        runId,
        card.kind,
        card.title,
        card.rationale,
        JSON.stringify(card.citations),
        card.change === null ? null : JSON.stringify(card.change),
      ],
    );
  }
  const { rows } = await x.query<{ requested_by: string }>(
    `UPDATE insight_run SET status = $2, finished_at = now(), failure_reason = $3
     WHERE id = $1 RETURNING requested_by`,
    [runId, status, reason],
  );
  const requestedBy = rows.at(0)?.requested_by;
  if (requestedBy === undefined) return;
  await recordActivity(x, {
    actorId: INSIGHTS_AGENT,
    activity: "ai",
    // Not the bare uuid: provTriples writes this as an IRI, and a schemeless one
    // breaks the projection bootstrap for every graph.
    target: `urn:weave:insight-run:${runId}`,
    label: `Insights run produced ${String(cards.length)} advisory card(s)`,
    onBehalfOf: requestedBy,
  });
}

const RUN_ROW = `
  SELECT r.id, r.requested_by AS "requestedBy", r.started_at AS "startedAt",
         r.finished_at AS "finishedAt", r.status, r.failure_reason AS "failureReason",
         COALESCE(c.cards, '[]'::jsonb) AS cards
  FROM insight_run r
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object(
             'id', i.id, 'kind', i.kind, 'title', i.title, 'rationale', i.rationale,
             'citations', i.citations, 'change', i.change
           ) ORDER BY i.id) AS cards
    FROM insight_card i WHERE i.run_id = r.id
  ) c ON true`;

/** The cached result: the most recent run with its cards, or `null` before any run. */
export async function latestRun(x: Executor = getPool()): Promise<InsightRun | null> {
  const { rows } = await x.query<InsightRun>(
    `${RUN_ROW} ORDER BY r.started_at DESC LIMIT 1`,
  );
  return rows.at(0) ?? null;
}
