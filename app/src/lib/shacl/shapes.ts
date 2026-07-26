/**
 * `shacl_shape` rows -> executable constraints.
 *
 * WHAT THIS IS NOT. oxigraph ships no SHACL engine — its JS surface is
 * `Store / parse / quad / literal / …` and nothing else (checked, not assumed:
 * `node -e "console.log(Object.keys(require('oxigraph')))"`). No SHACL engine is
 * installed either, and the seeded shapes are not SHACL RDF: `shacl_shape` stores a
 * single human-readable `constraint_` string per shape
 * (`sh:path bellbird:classification · sh:hasValue "restricted"`). So this compiles that string
 * into the SUBSET of SHACL the seeded shapes actually use and nothing more.
 *
 * SUPPORTED CONSTRAINT COMPONENTS — the whole list:
 *   * `sh:MinCountConstraintComponent`  (`sh:minCount N`)
 *   * `sh:HasValueConstraintComponent`  (`sh:hasValue "literal"`, plain literals only)
 * SUPPORTED PATHS: a single predicate, optionally wrapped in `sh:inversePath`.
 *
 * Everything else — `sh:maxCount`, `sh:datatype`, `sh:class`, `sh:pattern`, `sh:node`,
 * sequence/alternative paths, an IRI `sh:hasValue` — THROWS. That is the point: a
 * validator that skips a constraint it does not understand reports conformance it never
 * checked, which is worse than having no validator at all. Adding a component means
 * adding a branch here and a branch in `validate.ts`, deliberately.
 *
 * RFC 2119 -> `sh:severity` (.SPEC.md §7) is MUST -> Violation, SHOULD -> Warning,
 * MAY -> Info; `gov_statement.rfc` carries the keyword and `shacl_shape.severity` the
 * already-mapped result, so the mapping is applied at seed time, not here.
 *
 * ponytail: parsing a display string is not how you would store shapes if you were
 * starting over. Upgrade path when a third constraint component or a real per-document
 * policy graph arrives: seed the shapes as SHACL RDF into their own named graph and
 * validate with a real engine (`rdf-validate-shacl`), at which point this file deletes.
 */
import type { Executor } from "../db/pool";

/** `sh:severity`, 1:1 with the standard's three values (.SPEC.md §6, §7). */
export type Severity = "Violation" | "Warning" | "Info";

// `shacl_shape.severity` has a CHECK that permits only violation/warning, so `Info` is
// unreachable from seeded data today. It exists because `sh:severity` has three values
// and §7 maps MAY onto the third; dropping it would make the model lossy the day a
// MAY-derived shape is seeded.
const SEVERITY = new Map<string, Severity>([
  ["violation", "Violation"],
  ["warning", "Warning"],
  ["info", "Info"],
]);

/**
 * Prefixes the seeded `constraint_` strings use. Deliberately NOT the export
 * serializer's table (`export/turtle.ts`): that one is the publishing vocabulary and
 * binds `weave:` to `https://weave.dev/ns#`, while the projected graph uses
 * `https://weave.io/ontology/`. Reusing it would expand every CURIE to an IRI that
 * matches nothing, and the failure would look like a clean pass.
 */
const PREFIXES = new Map<string, string>([
  ["bellbird", "https://ont.bellbird.coffee/"],
  ["rdf", "http://www.w3.org/1999/02/22-rdf-syntax-ns#"],
  ["rdfs", "http://www.w3.org/2000/01/rdf-schema#"],
  ["sh", "http://www.w3.org/ns/shacl#"],
  ["skos", "http://www.w3.org/2004/02/skos/core#"],
  ["weave", "https://weave.io/ontology/"],
  ["xsd", "http://www.w3.org/2001/XMLSchema#"],
]);

/** Every failure in this module is one of these, so a caller can tell it apart. */
export class ShaclError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShaclError";
  }
}

export interface PathSpec {
  /** The predicate IRI. */
  predicate: string;
  /** `sh:inversePath` — the focus node is the OBJECT, not the subject. */
  inverse: boolean;
}

export type Constraint =
  | { component: "sh:MinCountConstraintComponent"; minCount: number }
  | { component: "sh:HasValueConstraintComponent"; hasValue: string };

export interface CompiledShape {
  id: string;
  /** A `KindId`; resolved to an `owl:Class` IRI against the graph at validation time. */
  targetKind: string;
  path: PathSpec;
  severity: Severity;
  constraint: Constraint;
  /** `sh:message`, verbatim, used as every result's `sh:resultMessage`. */
  message: string;
}

/** The `shacl_shape` columns validation needs. */
export interface ShapeRow {
  id: string;
  target_kind: string;
  severity: string;
  constraint_: string;
  message: string;
}

// Anchored, so anything with trailing junk fails rather than being half-read.
const INVERSE_PATH_RE = /^sh:path\s*\[\s*sh:inversePath\s+([^\s[\]]+)\s*\]$/;
const DIRECT_PATH_RE = /^sh:path\s+([^\s[\]]+)$/;
const MIN_COUNT_RE = /^sh:minCount\s+(\d+)$/;
const HAS_VALUE_RE = /^sh:hasValue\s+"([^"]*)"$/;

/** `bellbird:classification` or `<https://…>` -> an absolute IRI. */
export function expandCurie(shapeId: string, token: string): string {
  if (token.startsWith("<") && token.endsWith(">")) return token.slice(1, -1);
  const colon = token.indexOf(":");
  const namespace = PREFIXES.get(token.slice(0, colon));
  if (namespace === undefined) {
    throw new ShaclError(`${shapeId}: unknown prefix in "${token}"`);
  }
  return namespace + token.slice(colon + 1);
}

function parsePath(shapeId: string, clause: string): PathSpec {
  const inverse = INVERSE_PATH_RE.exec(clause);
  if (inverse) return { predicate: expandCurie(shapeId, inverse[1]), inverse: true };
  const direct = DIRECT_PATH_RE.exec(clause);
  if (direct) return { predicate: expandCurie(shapeId, direct[1]), inverse: false };
  throw new ShaclError(
    `${shapeId}: unsupported sh:path — "${clause}". Supported: one predicate, ` +
      `optionally inside [ sh:inversePath … ].`,
  );
}

function parseConstraint(shapeId: string, clause: string): Constraint {
  const min = MIN_COUNT_RE.exec(clause);
  if (min) {
    return { component: "sh:MinCountConstraintComponent", minCount: Number(min[1]) };
  }
  const has = HAS_VALUE_RE.exec(clause);
  if (has) return { component: "sh:HasValueConstraintComponent", hasValue: has[1] };
  // The loud failure, and unsupported BY CONSTRUCTION: there is no list of components
  // we reject, so one nobody has thought of lands here too rather than being ignored.
  throw new ShaclError(
    `${shapeId}: unsupported SHACL constraint component — "${clause}". ` +
      `Supported: sh:minCount N, sh:hasValue "literal".`,
  );
}

function parseSeverity(shapeId: string, severity: string): Severity {
  const mapped = SEVERITY.get(severity);
  if (mapped === undefined) {
    throw new ShaclError(`${shapeId}: unknown sh:severity "${severity}"`);
  }
  return mapped;
}

/**
 * One row -> one executable shape. Pure and DB-free, which is the whole reason the
 * parsing lives apart from the SPARQL: this is the half that can be wrong in a way no
 * integration test would notice.
 */
export function compileShape(row: ShapeRow): CompiledShape {
  const clauses = row.constraint_.split("·").map((c) => c.trim());
  if (clauses.length !== 2) {
    throw new ShaclError(
      `${row.id}: expected "sh:path … · <constraint>", got "${row.constraint_}"`,
    );
  }
  return {
    id: row.id,
    targetKind: row.target_kind,
    path: parsePath(row.id, clauses[0]),
    severity: parseSeverity(row.id, row.severity),
    constraint: parseConstraint(row.id, clauses[1]),
    message: row.message,
  };
}

const SELECT_SHAPES = `
  SELECT id, target_kind, severity, constraint_, message
  FROM shacl_shape ORDER BY id`;

/** Every seeded shape, compiled. Throws on the first one we cannot execute. */
export async function loadShapes(x: Executor): Promise<CompiledShape[]> {
  const { rows } = await x.query<ShapeRow>(SELECT_SHAPES);
  return rows.map(compileShape);
}
