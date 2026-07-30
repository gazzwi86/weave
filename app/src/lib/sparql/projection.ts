/**
 * Postgres → oxigraph watermarked projection (.SPEC.md §7, and the comment block at
 * the bottom of migrations/0003_baseline.sql, which is the binding statement of the rule).
 *
 * THE WATERMARK RULE. `change_log.version` is a BIGSERIAL, and sequences are not
 * transactional: a rolled-back transaction burns its version permanently and leaves a
 * hole no writer will ever fill. So "apply the contiguous prefix" stalls forever on the
 * first rolled-back test run, and "apply everything up to max(version)" skips a slow
 * writer that commits version 7 after 8 is already visible.
 *
 * The rule is therefore snapshot-based. `pg_snapshot_xmin(pg_current_snapshot())` is the
 * oldest transaction still running; every transaction older than it has already ended,
 * committed or aborted. A change_log ROW carries the id of the transaction that inserted
 * it in its system `xmin` column, and that is the only implementable comparison here —
 * versions and transaction ids are different counters, so the tempting
 * `WHERE version < pg_snapshot_xmin(…)` is meaningless (it merely happens to pass on a
 * fresh dev database where both counters are small, then loses data in production).
 *
 * A row whose xmin is older than the snapshot xmin is SETTLED: its outcome is decided
 * and, since we can see the row, it committed. Anything at or above the snapshot xmin
 * may still be in flight, so we stop there and leave it for the next tick. We apply the
 * settled PREFIX of the pending rows and step over holes inside it — a version we never
 * see below a settled row was burned by a rollback and is never coming back.
 *
 * `age()` rather than a plain `<`: a row's `xmin` is a 32-bit xid that wraps around, and
 * `age()` compares in modulo-2^32 arithmetic against the current counter, which a
 * numeric `<` does not. `pg_snapshot_xmin` returns an epoch-extended 64-bit `xid8`, so
 * it is masked back into the 32-bit xid space first — `'4294968078'::xid` is a hard
 * error, not a truncation (verified on PG17), so an unmasked cast would break the
 * projection outright after the first wraparound epoch.
 *
 * THE WATERMARK IS PER-STORE, AND THE STORE IS PER-PROCESS. It is held in the
 * `watermarks` WeakMap below, never in Postgres. A shared row is actively WRONG here:
 * two app processes each hold their own in-memory store, so process B can be at
 * version 100 while process A has applied 101 and advanced a shared row to 101 — B
 * then asks for `version > 101`, never applies 101, and serves stale SPARQL forever
 * with no error and no log. Two processes exist during any rolling deploy.
 *
 * Nothing is lost by dropping the durable row (migration 0005): the store is in-memory,
 * so a crash takes it with the watermark and the next boot cold-loads from `quad`
 * anyway — a durable watermark could only ever describe a store that no longer exists.
 *
 * ponytail: keyed by Store instance, so `dropStore()` and per-test stores get their
 * own watermark for free, and a Next.js hot reload that keeps the globalThis store
 * keeps its watermark with it. Ceiling: if the store ever becomes a shared Oxigraph
 * server container (store.ts's upgrade path), the watermark becomes shared state again
 * and belongs back in Postgres — keyed by store INSTANCE, not by the string 'oxigraph'.
 *
 * ORDER OF OPERATIONS, both load-bearing:
 *   - apply to the store FIRST, advance the watermark SECOND. A crash in between costs
 *     nothing (the store dies too), but a projection error mid-batch must not skip the
 *     rows it never applied. Replay is safe because RDF is set-based: re-adding a quad
 *     the store already has, or deleting one it no longer has, are both no-ops. The
 *     projection is at-least-once.
 *   - on a cold start read the frontier BEFORE the full load, never after. A later
 *     snapshot is a superset, so anything committed in between is replayed (idempotent);
 *     the other order sets the watermark past changes the load never saw.
 */
import type { Executor } from "../db/pool";
import type { Store } from "oxigraph";

import { toOxiQuad, type ProjectedQuadRow } from "./terms";

// Same globalThis trick as store.ts and db/pool.ts: a hot reload re-evaluates this
// module while keeping the globalThis store, and a fresh WeakMap would forget the
// watermark of a store that is still loaded (harmless — it would replay from 0 — but
// pointlessly slow on every edit).
const globalForWatermarks = globalThis as { weaveWatermarks?: WeakMap<Store, string> };
const watermarks = (globalForWatermarks.weaveWatermarks ??= new WeakMap<Store, string>());

// The oldest transaction still running, as a 32-bit xid (see the header on the mask).
const SNAPSHOT_XMIN = `(pg_snapshot_xmin(pg_current_snapshot())::text::numeric % 4294967296)::text::xid`;

// See the header: "this row's inserting transaction is older than the oldest
// transaction still running", wraparound-safe. Older xid => larger age.
const SETTLED = `age(c.xmin) > age(${SNAPSHOT_XMIN})`;

export const QUAD_TERMS = `
  gt.kind AS g_kind, gt.lexical AS g_lexical,
  st.kind AS s_kind, st.lexical AS s_lexical,
  pt.lexical AS p_lexical,
  ot.kind AS o_kind, ot.lexical AS o_lexical,
  dt.lexical AS o_datatype, ot.lang AS o_lang`;

// Both sources alias to `c`, so one join block serves the full load and the replay.
export const TERM_JOINS = `
  JOIN term gt ON gt.id = c.g
  JOIN term st ON st.id = c.s
  JOIN term pt ON pt.id = c.p
  JOIN term ot ON ot.id = c.o
  LEFT JOIN term dt ON dt.id = ot.datatype_id`;

const SELECT_ALL_QUADS = `SELECT ${QUAD_TERMS} FROM quad c ${TERM_JOINS}`;

const SELECT_PENDING = `
  SELECT c.version, c.op, ${SETTLED} AS settled, ${QUAD_TERMS}
  FROM change_log c ${TERM_JOINS}
  WHERE c.version > $1
  ORDER BY c.version`;

// The cold-start watermark: one below the lowest UNSETTLED version, or the highest
// version if everything has settled, or 0 for an empty log. Never past a version whose
// transaction may still be in flight — its quads are not in the full load either.
const SELECT_FRONTIER = `
  SELECT COALESCE(
           min(c.version) FILTER (WHERE NOT (${SETTLED})) - 1,
           max(c.version),
           0
         )::text AS frontier
  FROM change_log c`;

interface PendingRow extends ProjectedQuadRow {
  version: string;
  op: number; // 0 add | 1 delete
  settled: boolean;
}

export interface TickResult {
  applied: number;
  watermark: string;
}

/**
 * The settled prefix of `rows` (ascending by version) and the watermark it earns.
 *
 * Pure, so the one piece of logic whose failure mode is invisible data loss is
 * testable without a database. Stopping at the first unsettled row rather than
 * filtering unsettled rows out matters: an add and a delete of the same quad must not
 * be reordered, so a settled version above an unsettled one waits for the next tick.
 */
export function settledBatch<T extends { version: string; settled: boolean }>(
  applied: string,
  rows: readonly T[],
): { apply: T[]; watermark: string } {
  const stop = rows.findIndex((r) => !r.settled);
  const apply = stop === -1 ? [...rows] : rows.slice(0, stop);
  return { apply, watermark: apply.at(-1)?.version ?? applied };
}

/**
 * The highest `change_log.version` this store has applied. `"0"` for a store that has
 * never been projected into — which replays the whole log, and is correct: the ops are
 * applied in version order, so the end state is the same set of quads.
 */
export function appliedVersion(store: Store): string {
  return watermarks.get(store) ?? "0";
}

/** Applies one change_log row. Set semantics make both directions idempotent. */
function applyRow(store: Store, row: PendingRow): void {
  const q = toOxiQuad(row);
  if (row.op === 0) store.add(q);
  else store.delete(q);
}

/**
 * Applies the settled pending changes and advances the watermark. Idempotent, and
 * safe to call on a timer or after a write.
 */
export async function tick(x: Executor, store: Store): Promise<TickResult> {
  const applied = appliedVersion(store);
  const { rows } = await x.query<PendingRow>(SELECT_PENDING, [applied]);
  const { apply, watermark } = settledBatch(applied, rows);
  for (const row of apply) applyRow(store, row);
  watermarks.set(store, watermark);
  return { applied: apply.length, watermark };
}

/**
 * Loads the whole `quad` table into an empty store.
 *
 * ponytail: one statement, every row in memory at once. Ceiling is the store's own
 * ~millions-of-triples ceiling, so nothing is gained by paging under it; upgrade path
 * is the server-container move in docs/orientation/architecture.md §4.
 */
async function fullLoad(x: Executor, store: Store): Promise<number> {
  const { rows } = await x.query<ProjectedQuadRow>(SELECT_ALL_QUADS);
  for (const row of rows) store.add(toOxiQuad(row));
  return rows.length;
}

/**
 * Brings the store up to date at boot.
 *
 * An empty store is a COLD start: replaying all of history would be both slower and
 * wrong-shaped (it would have to start from version 0 whatever the watermark says), so
 * it takes the current state from `quad` in one shot and sets the watermark to the
 * frontier read beforehand. Because the store is in-memory, this is the branch that
 * runs on every real process start.
 *
 * A non-empty store is a WARM restart — a Next.js hot reload that kept the globalThis
 * store, or a caller re-checking after a crash — and only needs the pending tail, which
 * is exactly `tick`. Same code path as steady-state operation, so crash recovery is not
 * a separate mechanism that can rot untested.
 */
export async function bootstrap(x: Executor, store: Store): Promise<TickResult> {
  if (store.size > 0) return tick(x, store);
  const { rows } = await x.query<{ frontier: string }>(SELECT_FRONTIER);
  const frontier = rows[0]?.frontier ?? "0";
  const applied = await fullLoad(x, store);
  watermarks.set(store, frontier);
  return { applied, watermark: frontier };
}
