/**
 * Publish — `POST /api/v1/versions` (Versions & changes GAP close, 2026-07-31). This
 * replaces the page-local "published" banner overlay `VersionsTemplate.tsx` faked.
 *
 * WHAT PUBLISHING ACTUALLY DOES. `merge.ts` writes a merged proposal's delta straight
 * into `MAIN_GRAPH` — the graph is always current, there is no separate "draft" graph to
 * promote. So publishing mints the next `model_version` row, flips which one is current,
 * and CUTS THE VERSION AT A POINT IN THE LOG: `change_log_version` records the head of
 * `change_log` in this transaction (migrations/0031). That watermark is what makes a
 * version a real historical state rather than a label — `store/history.ts` replays the
 * log back from the present to answer "what did the model say at v14", and the Advanced
 * diff drawer's lines are derived from the log between two watermarks. Nothing is
 * copied; 0031's header argues replay against snapshot graphs.
 *
 * WHAT IT PUBLISHES is THE CHANGESET: every proposal merged since the last publish.
 * `published_in_version_id` (migrations/0020) is stamped on all of them here, in this
 * transaction, which is what makes "still on the changeset" a query — merged AND
 * unstamped — instead of the "every merged proposal, forever" the UI used to guess.
 */
import { getPool, withTransaction, type Executor } from "../db/pool";
import { internTerm } from "../db/terms";
import type { ModelVersion } from "../schemas/graph";

import { createNotification, type NewNotification } from "./notifications";
import { recordActivity } from "./provenance";
import { iri, MAIN_GRAPH } from "./triples";

/** "v14" -\> "v15", mirroring `ui/templates/versions/versionsDerive.ts`'s own helper —
 *  duplicated rather than imported because the store does not depend on `@ui`. */
function nextVersionId(currentVersion: string): string {
  const n = Number.parseInt(currentVersion.replace(/^v/, ""), 10);
  return Number.isNaN(n) ? "next" : `v${String(n + 1)}`;
}

/** The "a version you contributed to published" notification (2026-07-31). */
export function publishNotification(
  nextId: string,
  releaseNote: string,
): NewNotification {
  return {
    category: "system",
    title: `${nextId} published`,
    body: releaseNote,
    context: "Model",
    when: "Just now",
    link: { section: "constitution", sub: "versions" },
  };
}

async function runPublish(
  x: Executor,
  releaseNote: string,
  actor: string,
): Promise<ModelVersion> {
  const { rows } = await x.query<{ id: string }>(
    `SELECT id FROM model_version WHERE is_current FOR UPDATE`,
  );
  const nextId = nextVersionId(rows[0]?.id ?? "v0");
  const graphId = await internTerm(x, iri(MAIN_GRAPH));
  const publishedAt = new Date().toISOString().slice(0, 16).replace("T", " ");
  await x.query(`UPDATE model_version SET is_current = false WHERE is_current`);
  // THE CUT. `change_log` is the history (db/quads.ts fuses every quad write to its log
  // row), so a version is the head of that log at the instant it is published.
  await x.query(
    `INSERT INTO model_version (id, graph_id, published_at_label, published_by, is_current, release_note, change_log_version)
     VALUES ($1, $2, $3, $4, true, $5, (SELECT COALESCE(max(version), 0) FROM change_log))`,
    [nextId, graphId, publishedAt, actor, releaseNote],
  );
  // THE CHANGESET IS WHAT THIS VERSION PUBLISHES: every merged proposal not already
  // stamped. Same transaction as the version row on purpose (migrations/0020) — a
  // version that existed for one instant without its proposals would make the drawer
  // re-offer changes it had just frozen.
  const { rows: stamped } = await x.query<{ author_id: string }>(
    `UPDATE proposal SET published_in_version_id = $1
     WHERE status = 'merged' AND published_in_version_id IS NULL
     RETURNING author_id`,
    [nextId],
  );
  // One notification per author, not per proposal — publishing three of one
  // person's proposals in the same version tells them once, not three times.
  const authors = new Set(stamped.map((r) => r.author_id));
  authors.delete(actor);
  for (const author of authors) {
    await createNotification(
      author,
      "version-published",
      publishNotification(nextId, releaseNote),
      x,
    );
  }
  await recordActivity(x, {
    actorId: actor,
    activity: "publish",
    target: MAIN_GRAPH,
    label: `Published ${nextId}: ${releaseNote}`,
    generated: [nextId],
  });
  return { id: nextId, publishedAt, by: actor, current: true, releaseNote };
}

/**
 * Publishes the current graph as the next version. `actor` is the acting session's
 * user — required, the same rule `mergeProposal` follows (a person's own act, never
 * defaulted). Given an `x` this runs in the caller's transaction; without one it opens
 * its own.
 */
export async function publishVersion(
  releaseNote: string,
  actor: string,
  x?: Executor,
): Promise<ModelVersion> {
  if (x !== undefined) return runPublish(x, releaseNote, actor);
  return withTransaction((tx) => runPublish(tx, releaseNote, actor), getPool());
}
