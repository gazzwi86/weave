/**
 * Publish — `POST /api/v1/versions` (Versions & changes GAP close, 2026-07-31). This
 * replaces the page-local "published" banner overlay `VersionsTemplate.tsx` faked.
 *
 * WHAT PUBLISHING ACTUALLY DOES, given the architecture already in place. `merge.ts`
 * already writes a merged proposal's delta straight into `MAIN_GRAPH` — the graph is
 * always current, there is no separate "draft" graph to promote. Every seeded
 * `model_version` row (`scripts/seed.mjs`) already points its `graph_id` at that same
 * `MAIN_GRAPH` term, `is_current` picking which row is "the" version. Publishing is
 * therefore exactly what the data model already encodes: mint the next `model_version`
 * row over the live graph and flip which one is current. It is a tag over one graph,
 * not a snapshot of a second one — matching every row this table has ever held.
 *
 * WHAT IT PUBLISHES is THE CHANGESET: every proposal merged since the last publish.
 * `published_in_version_id` (migrations/0020) is stamped on all of them here, in this
 * transaction, which is what makes "still on the changeset" a query — merged AND
 * unstamped — instead of the "every merged proposal, forever" the UI used to guess.
 *
 * ponytail: no live triple diff is computed for the new version — `release_note` is the
 * whole record of what changed, and the timeline now shows it. `version_diff`/
 * `version_diff_line` hold AUTHORED diff lines for the seeded versions only
 * (migrations/0003's own ponytail note); recomputing a real diff needs versions to be
 * actual graph snapshots, which they are not. Ceiling: the Advanced diff drawer has no
 * triples to show for a version this route publishes. Upgrade path is the one already on
 * record in migrations/0003_baseline.sql.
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
  await x.query(
    `INSERT INTO model_version (id, graph_id, published_at_label, published_by, is_current, release_note)
     VALUES ($1, $2, $3, $4, true, $5)`,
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
