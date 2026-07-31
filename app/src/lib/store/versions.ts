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
 * ponytail: no live triple diff is computed for the new version (`release_note` is the
 * whole record of what changed). `version_diff`/`version_diff_line` hold AUTHORED diff
 * lines for the seeded versions only (migrations/0003's own ponytail note) — recomputing
 * a real diff needs versions to be actual graph snapshots, which they are not. Ceiling:
 * the Advanced diff drawer shows "no diff recorded" for a version this route publishes.
 * Upgrade path is the one already on record in migrations/0003_baseline.sql.
 */
import { getPool, withTransaction, type Executor } from "../db/pool";
import { internTerm } from "../db/terms";
import type { ModelVersion } from "../schemas/graph";

import { recordActivity } from "./provenance";
import { iri, MAIN_GRAPH } from "./triples";

/** "v14" -\> "v15", mirroring `ui/templates/versions/versionsDerive.ts`'s own helper —
 *  duplicated rather than imported because the store does not depend on `@ui`. */
function nextVersionId(currentVersion: string): string {
  const n = Number.parseInt(currentVersion.replace(/^v/, ""), 10);
  return Number.isNaN(n) ? "next" : `v${String(n + 1)}`;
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
