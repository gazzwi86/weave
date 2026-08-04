/**
 * Replaces `assertPathOccurs`'s throw with a report FIELD that never throws
 * (axioms-and-reasoner.md §8.4, Phase 1 task 7).
 *
 * `assertPathOccurs` (validate.ts, deleted this task) turned "the shape and
 * the model do not share a vocabulary" into a thrown 500 — correct for a
 * seeded demo, wrong for a first-run empty workspace (docs/risks.md item 14,
 * already named as `assertPathOccurs`'s own upgrade path). `applicable` is
 * that upgrade: `false` reads as "not yet applicable" in the UI instead of
 * vanishing the shape from the report entirely.
 *
 * DEVIATES from the Phase 1 guide's literal
 * `applicability(store, graph, shapeIri, path)` signature. `shapeIri` alone cannot answer "no targets"
 * without re-resolving the target class via `targetClass()` — and
 * `targetClass()` THROWS when the kind is not found, which would smuggle
 * the exact throw this function exists to remove back in through the side
 * door. `validateShape` (validate.ts) already resolves the target class and
 * counts targets before this runs, so `targets` (the count) is what it
 * actually has in hand and what "no targets" needs; passing the shape IRI
 * back in to re-derive the same number would be do-work-twice, not a
 * simplification. Flagged in the Phase 1 report as a plan-vs-code deviation.
 */
import type { Store } from "oxigraph";

import { query } from "../sparql/store";
import type { PathSpec } from "./constraints";

/**
 * `targets` is the shape's already-resolved denominator (`ShapeReport.targets`).
 * `path` is `null` for a path shape this executor cannot run as a single
 * predicate (a sequence, alternative, or `sh:zeroOrMorePath` — outside the
 * seven components' scope, §8.2) — `CompiledShape.path` is always a real
 * `PathSpec` today (`parse.ts` throws before producing anything else), so in
 * practice this branch is exercised directly by this module's own tests, not
 * yet reachable through `validateGraph`.
 *
 *   - no targets                          → false
 *   - a single-predicate path, no matches → false
 *   - a single-predicate path, a match    → true
 *   - a sequence/alternative/`*` path     → null (unknown, not "clean")
 */
export function applicability(
  store: Store,
  graph: string,
  targets: number,
  path: PathSpec | null,
): boolean | null {
  if (targets === 0) return false;
  if (path === null) return null;
  // Safe: graph passes assertGraphIri before any caller reaches here, and the
  // predicate comes from a compiled shape, never from a request.
  // nosemgrep: no-sparql-interpolation
  const occurs = query(`ASK { GRAPH <${graph}> { ?s <${path.predicate}> ?o } }`, store);
  return occurs === true;
}
