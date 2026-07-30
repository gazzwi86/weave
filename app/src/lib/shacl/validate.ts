/**
 * Runs the compiled shapes against ONE named graph and produces `sh:ValidationResult`s.
 *
 * The result type is the standard's, field for field, because .SPEC.md §6 says the
 * violations dashboard is "built 1:1 on `sh:ValidationReport`" — the UI reads
 * `sh:focusNode` / `sh:resultPath` / `sh:resultSeverity` / `sh:resultMessage` directly
 * rather than a bespoke shape we would then have to keep in sync with the standard.
 *
 * PER NAMED GRAPH, always. A proposal branch is a named graph (.SPEC.md §7), so
 * "does this validate?" has no answer without one — the graph is a required argument
 * here and part of the cache key in `cache.ts`.
 *
 * TWO WAYS THIS COULD SILENTLY UNDER-REPORT, both closed:
 *   1. An EMPTY store answers every query with nothing, so "no data" and "all data
 *      valid" would be the same report. Nothing calls `bootstrap()` at app start yet
 *      (.TASKS.md item 4), which makes that the likely state, not the unlikely one.
 *      `assertPopulated` turns it into a thrown error.
 *   2. Targeting. `sh:targetClass` is `rdfs:subClassOf*`-transitive; this matches
 *      `rdf:type` EXACTLY. The graph now DOES have a class hierarchy — every kind is
 *      `rdfs:subClassOf` its stratum class, and `weave:Task` sits under
 *      `weave:BehaviourElement` under `weave:TriggerElement` under `weave:Element`.
 *      Exact matching is still correct, and structurally so rather than by luck: a
 *      shape targets a `weave:kindId`, `targetClass` resolves the kind through that
 *      predicate, and no abstract superclass carries one — so no shape can target a
 *      class that has subclasses. Entities are typed with their leaf kind and nothing
 *      else. Recheck this if an abstract class ever gains a `kindId`.
 *   3. A shape whose path NOBODY asserts. Every seeded shape used to check a predicate
 *      the model had never contained (`dataClassification`, `masking`, …), so the
 *      governance layer ran green while checking nothing — docs/risks.md item 9.
 *      `assertPathOccurs` makes that a thrown error rather than a report.
 *
 * ponytail: ONE graph, read literally — no branch union. `migrations/0003_baseline.sql`
 * says a proposal branch graph holds a DELTA and that "merge replays the branch delta
 * into main", so a branch does not carry the `weave:kindId` class definitions and
 * `targetClass` will throw on it rather than mis-report. No branch graph exists yet
 * (the seeded database has only `urn:weave:graph:main`), so this is untested either
 * way. Upgrade path when the first proposal branch is validated: resolve targets and
 * paths over branch-over-main union semantics — branch adds win, branch deletes
 * subtract — which is a decision about merge semantics, not a tweak to this function.
 *
 * No presentation lives here. `sh:value` is `null` for both supported components,
 * because SHACL genuinely reports no value for a min-count or has-value failure; the
 * governance mapper is what turns that into "— (absent)".
 */
import type { Store } from "oxigraph";
import type { Term } from "oxigraph";

import type { Executor } from "../db/pool";
import { query } from "../sparql/store";
import {
  loadShapes,
  ShaclError,
  type CompiledShape,
  type PathSpec,
  type Severity,
} from "./shapes";

const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const KIND_ID = "https://weave.io/ontology/kindId";

/** One `sh:ValidationResult`. Property names are the SHACL ones, minus the `sh:`. */
export interface ValidationResult {
  focusNode: string;
  resultPath: string;
  /** True when `resultPath` is an `sh:inversePath` — the UI renders the arrow. */
  inversePath: boolean;
  /** `sh:value`. Always null for min-count/has-value: SHACL reports none. */
  value: string | null;
  resultSeverity: Severity;
  /** `sh:sourceShape`, as the `shacl_shape.id`. */
  sourceShape: string;
  sourceConstraintComponent: string;
  resultMessage: string;
}

/** Per-shape context the report carries alongside the results. */
export interface ShapeReport {
  id: string;
  severity: Severity;
  /** How many focus nodes the shape was checked against — the denominator. */
  targets: number;
}

/** One `sh:ValidationReport` over one named graph. */
export interface ValidationReport {
  graph: string;
  conforms: boolean;
  results: ValidationResult[];
  shapes: ShapeReport[];
  stats: { shapes: number; violations: number; warnings: number; info: number };
}

// An absolute IRI with nothing that could break out of `GRAPH <…>`. The graph is
// caller-supplied and is interpolated into SPARQL, so it is a trust boundary.
const GRAPH_IRI_RE = /^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|\\^`]+$/;

export function assertGraphIri(graph: string): void {
  if (!GRAPH_IRI_RE.test(graph)) {
    throw new ShaclError(`not an absolute graph IRI: "${graph}"`);
  }
}

/** SPARQL string literal. Only `"` and `\` can end or extend the token. */
function sparqlLiteral(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function bindings(store: Store, sparql: string): Map<string, Term>[] {
  return query(sparql, store) as Map<string, Term>[];
}

/** `?focus <p> ?v` or, for an inverse path, `?v <p> ?focus`. */
function pathPattern(path: PathSpec, object: string): string {
  return path.inverse
    ? `${object} <${path.predicate}> ?focus`
    : `?focus <${path.predicate}> ${object}`;
}

/** An empty graph must never be reported as a conforming one. */
export function assertPopulated(store: Store, graph: string): void {
  // Safe: graph is validated by assertGraphIri before any caller reaches here,
  // and it never carries request data.
  // nosemgrep: no-sparql-interpolation
  if (query(`ASK { GRAPH <${graph}> { ?s ?p ?o } }`, store) !== true) {
    throw new ShaclError(
      `graph <${graph}> is empty — validating it would report conformance that was ` +
        `never checked. Project it first (sparql/projection.ts bootstrap/tick).`,
    );
  }
}

/**
 * A shape's path must occur at least once in the graph it targets.
 *
 * A shape nobody's data can satisfy OR violate is not a control, it is decoration:
 * min-count fails every target for a reason that has nothing to do with the target,
 * and has-value fails every target the same way. Both look like findings and neither
 * is one. The disjoint-vocabulary bug that motivates this (docs/risks.md item 9) was
 * invisible precisely because the reports it produced were plausible.
 *
 * Occurrence is counted over the WHOLE named graph, not just the shape's targets: a
 * predicate asserted somewhere and nowhere on this class is a real finding about this
 * class, while a predicate asserted nowhere at all is a finding about the shape.
 *
 * ponytail: this makes "no dataset carries a classification yet" a thrown error
 * rather than N violations, which is the wrong answer for a genuinely empty new
 * workspace (docs/risks.md item 14). Ceiling: it is right for a seeded demo and
 * wrong for a first-run graph. Upgrade path when empty workspaces are designed for:
 * demote to an `sh:Info` result carried in the report, so the shape reports "not yet
 * applicable" instead of vanishing.
 */
export function assertPathOccurs(
  store: Store,
  graph: string,
  shape: CompiledShape,
): void {
  // Safe: graph passes assertGraphIri and the predicate comes from the compiled
  // shape registry, not from a request.
  // nosemgrep: no-sparql-interpolation
  const occurs = query(
    `ASK { GRAPH <${graph}> { ?s <${shape.path.predicate}> ?o } }`,
    store,
  );
  if (occurs !== true) {
    throw new ShaclError(
      `${shape.id}: sh:path <${shape.path.predicate}> occurs zero times in graph ` +
        `<${graph}> — the shape and the model do not share a vocabulary, so it can ` +
        `neither pass nor fail. Fix the shape, or assert the predicate.`,
    );
  }
}

/**
 * The class IRI a `KindId` names, e.g. `dataset` → `weave:Dataset`.
 * Throws when the kind is absent: zero targets and "this graph does not define the
 * kind" are different answers, and only one of them is a pass.
 */
export function targetClass(store: Store, graph: string, kind: string): string {
  const rows = bindings(
    store,
    `SELECT ?class WHERE { GRAPH <${graph}> { ?class <${KIND_ID}> ?k
       FILTER(str(?k) = ${sparqlLiteral(kind)}) } }`,
  );
  const iri = rows[0]?.get("class")?.value;
  if (rows.length !== 1 || iri === undefined) {
    throw new ShaclError(
      `graph <${graph}> defines ${String(rows.length)} classes for kind "${kind}", expected 1`,
    );
  }
  return iri;
}

export function countTargets(store: Store, graph: string, cls: string): number {
  const rows = bindings(
    store,
    `SELECT (COUNT(DISTINCT ?focus) AS ?n)
     WHERE { GRAPH <${graph}> { ?focus <${RDF_TYPE}> <${cls}> } }`,
  );
  return Number(rows[0]?.get("n")?.value ?? "0");
}

/** Focus nodes failing the shape, as IRIs, ascending — the report must be stable. */
function failingNodes(
  store: Store,
  graph: string,
  cls: string,
  shape: CompiledShape,
): string[] {
  const target = `?focus <${RDF_TYPE}> <${cls}> .`;
  const where =
    shape.constraint.component === "sh:MinCountConstraintComponent"
      ? `SELECT ?focus (COUNT(?v) AS ?n) WHERE { GRAPH <${graph}> {
           ${target} OPTIONAL { ${pathPattern(shape.path, "?v")} } } }
         GROUP BY ?focus HAVING (COUNT(?v) < ${String(shape.constraint.minCount)})`
      : `SELECT ?focus WHERE { GRAPH <${graph}> { ${target}
           FILTER NOT EXISTS { ${pathPattern(shape.path, sparqlLiteral(shape.constraint.hasValue))} } } }`;
  return bindings(store, where)
    .map((b) => b.get("focus")?.value ?? "")
    .sort((a, b) => (a < b ? -1 : 1));
}

/** One shape against one graph: its target count and its `sh:ValidationResult`s. */
export function validateShape(
  store: Store,
  graph: string,
  shape: CompiledShape,
): { report: ShapeReport; results: ValidationResult[] } {
  const cls = targetClass(store, graph, shape.targetKind);
  assertPathOccurs(store, graph, shape);
  const results = failingNodes(store, graph, cls, shape).map((focusNode) => ({
    focusNode,
    resultPath: shape.path.predicate,
    inversePath: shape.path.inverse,
    value: null,
    resultSeverity: shape.severity,
    sourceShape: shape.id,
    sourceConstraintComponent: shape.constraint.component,
    resultMessage: shape.message,
  }));
  return {
    report: {
      id: shape.id,
      severity: shape.severity,
      targets: countTargets(store, graph, cls),
    },
    results,
  };
}

function tally(results: readonly ValidationResult[], severity: Severity): number {
  return results.filter((r) => r.resultSeverity === severity).length;
}

/** Assembles the report. Pure over already-run shapes, so the arithmetic is testable. */
export function buildReport(
  graph: string,
  parts: readonly { report: ShapeReport; results: ValidationResult[] }[],
): ValidationReport {
  const results = parts.flatMap((p) => p.results);
  return {
    graph,
    // SHACL conformance is Violation-only in spirit but any-result by the letter:
    // `sh:conforms` is false when the report has ANY result. Kept to the letter; the
    // gate/warning split is `stats`, which is what §6 says severity is for.
    conforms: results.length === 0,
    results,
    shapes: parts.map((p) => p.report),
    stats: {
      shapes: parts.length,
      violations: tally(results, "Violation"),
      warnings: tally(results, "Warning"),
      info: tally(results, "Info"),
    },
  };
}

/** Every seeded shape against one named graph. */
export async function validateGraph(
  x: Executor,
  store: Store,
  graph: string,
): Promise<ValidationReport> {
  assertGraphIri(graph);
  assertPopulated(store, graph);
  const shapes = await loadShapes(x);
  return buildReport(
    graph,
    shapes.map((shape) => validateShape(store, graph, shape)),
  );
}
