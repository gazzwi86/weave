/**
 * The on-demand validation cache (.SPEC.md §10, DECIDED 2026-07-25).
 *
 * SHACL results are computed WHEN ASKED FOR, the page renders a loading state while the
 * check runs, and the answer is kept for an hour. That is not the denormalised count §4
 * forbids: what is stored is a computed artefact CARRYING ITS OWN EXPIRY, and the number
 * on screen is always the true result of a real check over real data. A stored tally has
 * no expiry and no way to disagree loudly; this one does both.
 *
 * The three properties the ruling names, all here:
 *   * the key IS the named graph — a proposal branch validates differently from main,
 *     so one report per graph and never a shared one;
 *   * `computedAt` / `expiresAt` come back with every report, so a stale-looking number
 *     is explainable in the UI rather than mysterious;
 *   * `invalidate()` is the explicit re-check.
 *
 * ponytail: an in-process `Map`. Ceiling, precisely: per container. It does not survive
 * a restart (first request after a deploy pays the recompute), and two replicas can hold
 * two different answers for the same graph until both expire — bounded by the TTL, never
 * unbounded. Upgrade path when either bites: move this Map to a `shacl_report` table
 * keyed `(graph)` with an `expires_at` column, or to Redis; `getReport`'s signature is
 * already the one a shared store would have, so only the body changes.
 */
import type { Store } from "oxigraph";

import type { Executor } from "../db/pool";
import { validateGraph, assertGraphIri, type ValidationReport } from "./validate";

/** ~1h, as decided. */
export const TTL_MS = 60 * 60 * 1000;

export interface CachedReport {
  report: ValidationReport;
  /** ISO 8601. When the check actually ran. */
  computedAt: string;
  /** ISO 8601. After this the next request recomputes. */
  expiresAt: string;
}

// Same globalThis reason as db/pool.ts and sparql/store.ts: a Next.js hot reload
// re-evaluates the module and a module-level Map would be silently emptied on each edit.
const globalForShacl = globalThis as { weaveShaclReports?: Map<string, CachedReport> };

function reports(): Map<string, CachedReport> {
  globalForShacl.weaveShaclReports ??= new Map<string, CachedReport>();
  return globalForShacl.weaveShaclReports;
}

/** Pure: stamps a report with its computation and expiry times. */
export function stamp(
  report: ValidationReport,
  now: number,
  ttlMs = TTL_MS,
): CachedReport {
  return {
    report,
    computedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlMs).toISOString(),
  };
}

/** Pure: an entry is usable strictly before its expiry. */
export function isFresh(entry: CachedReport, now: number): boolean {
  return Date.parse(entry.expiresAt) > now;
}

/**
 * The governance slice's entry point: the current validation report for one named
 * graph, computed on first ask and cached until it expires.
 *
 * `now` is an argument rather than a `Date.now()` call so the expiry rule is testable
 * without fake timers.
 */
export async function getReport(
  x: Executor,
  store: Store,
  graph: string,
  now: number = Date.now(),
): Promise<CachedReport> {
  assertGraphIri(graph);
  const cached = reports().get(graph);
  if (cached && isFresh(cached, now)) return cached;
  const entry = stamp(await validateGraph(x, store, graph), now);
  reports().set(graph, entry);
  return entry;
}

/**
 * The explicit re-check. With a graph, drops that graph's report; with none, drops all
 * of them (what a projection rebuild wants). The next `getReport` recomputes.
 */
export function invalidate(graph?: string): void {
  if (graph === undefined) reports().clear();
  else reports().delete(graph);
}
