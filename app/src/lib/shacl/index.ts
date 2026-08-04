/**
 * SHACL validation, on demand, per named graph, cached ~1h (.SPEC.md §10).
 *
 * The whole surface the governance slice needs:
 *
 *   const \{ report, computedAt, expiresAt \} = await getReport(pool, getStore(), graph);
 *   report.results  // sh:ValidationResult[] — group by `sourceShape` for the rules tab
 *   report.shapes   // per-shape target counts (RuleSchema.targets)
 *   report.stats    // \{ shapes, violations, warnings, info \}
 *   invalidate(graph)  // the explicit re-check button
 *
 * THE GATE IS `stats.violations > 0`, NOT `!conforms`. `sh:conforms` is false when the
 * report holds ANY result at any severity — that is the standard, and it is kept. But
 * §6 says `sh:severity` is what splits gate from warning, so a graph whose only results
 * are Warnings must still publish. Gating on `conforms` would block it.
 *
 * Everything throws `ShaclError` rather than degrading: an empty graph, an unknown
 * kind, or a constraint component this engine does not implement are all loud.
 */
export { getReport, invalidate, TTL_MS, type CachedReport } from "./cache";
export {
  validateGraph,
  type ShapeReport,
  type ValidationReport,
  type ValidationResult,
} from "./validate";
export { ShaclError } from "./constraints";
export {
  parseShapeMeta,
  parseShapes,
  type CompiledShape,
  type Severity,
  type ShapeMeta,
} from "./parse";
export { loadPolicyStore } from "../sparql/branch";
// `renderShape`/`shapeIri` are exported for the rule drawer's AI draft: a
// drafted shape is rendered by the same code path seed/backfill use, so a
// constraint clause the engine cannot express throws `ShaclError` before it
// reaches the editor (formerly `compileShape`, `shapes.ts`, task 7).
export {
  constraintText,
  renderShape,
  renderShapeToQuads,
  shapeId,
  shapeIri,
  type ShapeRow,
} from "./render";
