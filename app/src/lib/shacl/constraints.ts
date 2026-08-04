/**
 * The seven constraint components the rule drawer offers, as SPARQL over oxigraph
 * (axioms-and-reasoner.md §8.2, Phase 1 task 2 — replaces the dependency audit that
 * G1 made moot on 2026-08-04: no SHACL engine ships, so this IS the engine).
 *
 * `validateShape` (validate.ts) used to hand-write this SPARQL for two components.
 * This generalises it to the seven and stops there: `sh:or`/`sh:and`/`sh:not`,
 * `sh:node`, `sh:qualifiedValueShape` and `sh:sparql` need a real SHACL engine
 * (§8.5, trimmed after G1) and are refused BY CONSTRUCTION — `Constraint` below is
 * the closed list, so a component nobody has named yet is a TypeScript error at the
 * call site, not a silently-skipped check.
 *
 * TARGETING is `rdf:type/rdfs:subClassOf*`, transitive, baked into every query this
 * module builds (§8.2 "what still moves"): a verified no-op over the seeded graph
 * today (no kind class subclasses another), and correct once one does.
 *
 * ESCAPING is the security-relevant part of this file, and it is ONE function used
 * by every branch, not eight inline template literals. A `sh:pattern` value is a
 * user-authored regex arriving from a governance document; `sh:hasValue`/`sh:in`
 * members and `sh:class` are author-supplied too (hand-typed in the rule drawer, or
 * drafted by a model). Every one of them reaches SPARQL through `sparqlLiteral` or
 * `sparqlIri` — never interpolated raw. A regex goes in AS a string literal's
 * contents (so it still runs as a regex inside `REGEX(...)`), never as query syntax.
 */
/**
 * Every failure in this module is one of these, so a caller can tell it apart.
 *
 * Duplicated from `shapes.ts` rather than imported FOR NOW: task 2 modifies
 * nothing outside this file (see the header), and `shapes.ts` dies whole in task
 * 7, at which point `index.ts` re-exports this one as the canonical `ShaclError`
 * and the duplicate goes with it.
 */
export class ShaclError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShaclError";
  }
}

const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const RDFS_SUBCLASS_OF = "http://www.w3.org/2000/01/rdf-schema#subClassOf";
// No PREFIX declarations anywhere in this file (matches validate.ts's style), so
// xsd:decimal is spelled out rather than relying on a prologue nothing here emits.
const XSD_DECIMAL = "http://www.w3.org/2001/XMLSchema#decimal";

/** A shape's `sh:path`. Sequence/alternative paths are `parse.ts`'s territory
 * (§8.2): they can be READ and rendered as text, but this executor — like the
 * rule drawer that authors shapes — only ever targets a single predicate. */
export interface PathSpec {
  /** The predicate IRI. */
  predicate: string;
  /** `sh:inversePath` — the focus node is the OBJECT, not the subject. */
  inverse: boolean;
}

/** Every constraint component the rule drawer offers, and no more (§8.2, §8.5). */
export type Constraint =
  | { component: "sh:MinCountConstraintComponent"; minCount: number }
  | { component: "sh:MaxCountConstraintComponent"; maxCount: number }
  | { component: "sh:HasValueConstraintComponent"; hasValue: string }
  | { component: "sh:DatatypeConstraintComponent"; datatype: string }
  | { component: "sh:PatternConstraintComponent"; pattern: string }
  | { component: "sh:InConstraintComponent"; in: readonly string[] }
  | { component: "sh:RangeConstraintComponent"; min?: number; max?: number }
  | { component: "sh:ClassConstraintComponent"; class: string };

// Only `"` and `\` can end or extend a SPARQL string-literal token — the one place
// any author-supplied string (a regex, a hasValue, an sh:in member) is escaped.
export function sparqlLiteral(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

// An absolute IRI with nothing that could break out of `<…>` — same trust-boundary
// shape as `validate.ts`'s `assertGraphIri`, reused here because `sh:class` values
// are author-supplied (hand-typed or model-drafted), not registry constants.
const IRI_RE = /^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|\\^`]+$/;
export function sparqlIri(iri: string): string {
  if (!IRI_RE.test(iri)) {
    throw new ShaclError(`not an absolute IRI: "${iri}"`);
  }
  return `<${iri}>`;
}

/** `?focus <p> ?v` or, for an inverse path, `?v <p> ?focus`. */
function pathPattern(path: PathSpec, object: string): string {
  return path.inverse
    ? `${object} <${path.predicate}> ?focus`
    : `?focus <${path.predicate}> ${object}`;
}

/** `?focus a/rdfs:subClassOf* <targetClass>` — transitive, one triple. */
function targetPattern(targetClass: string): string {
  return `?focus <${RDF_TYPE}>/<${RDFS_SUBCLASS_OF}>* <${targetClass}>`;
}

/**
 * The SELECT whose rows are the failures: `?focus`, and `?value` where the
 * component reports one (`sh:datatype`, `sh:pattern`, `sh:in`, the range pair,
 * `sh:class` — §8.2). The cardinality components (`sh:minCount`, `sh:maxCount`,
 * `sh:hasValue`) report the focus node only, exactly as they do today: SHACL
 * genuinely reports no single offending value for those.
 */
export function constraintQuery(
  graph: string,
  targetClass: string,
  path: PathSpec,
  c: Constraint,
): string {
  const target = `${targetPattern(targetClass)} .`;
  switch (c.component) {
    case "sh:MinCountConstraintComponent":
      return `SELECT ?focus (COUNT(?v) AS ?n) WHERE { GRAPH <${graph}> {
          ${target} OPTIONAL { ${pathPattern(path, "?v")} } } }
        GROUP BY ?focus HAVING (COUNT(?v) < ${String(c.minCount)})`;

    case "sh:MaxCountConstraintComponent":
      return `SELECT ?focus (COUNT(?v) AS ?n) WHERE { GRAPH <${graph}> {
          ${target} ${pathPattern(path, "?v")} } }
        GROUP BY ?focus HAVING (COUNT(?v) > ${String(c.maxCount)})`;

    case "sh:HasValueConstraintComponent":
      return `SELECT ?focus WHERE { GRAPH <${graph}> { ${target}
          FILTER NOT EXISTS { ${pathPattern(path, sparqlLiteral(c.hasValue))} } } }`;

    case "sh:DatatypeConstraintComponent":
      return `SELECT ?focus ?value WHERE { GRAPH <${graph}> { ${target}
          ${pathPattern(path, "?value")}
          FILTER (!isLiteral(?value) || datatype(?value) != ${sparqlIri(c.datatype)}) } }`;

    case "sh:PatternConstraintComponent":
      return `SELECT ?focus ?value WHERE { GRAPH <${graph}> { ${target}
          ${pathPattern(path, "?value")}
          FILTER (!isLiteral(?value) || !REGEX(str(?value), ${sparqlLiteral(c.pattern)})) } }`;

    case "sh:InConstraintComponent": {
      // sh:in () admits nothing, so every value would fail for a reason that has
      // nothing to do with the data — the same decoration problem `applicable`
      // exists to catch. Refuse it here, where it is authored.
      if (c.in.length === 0) {
        throw new ShaclError("sh:InConstraintComponent needs at least one value");
      }
      const terms = c.in.map((v) => sparqlLiteral(v)).join(", ");
      return `SELECT ?focus ?value WHERE { GRAPH <${graph}> { ${target}
          ${pathPattern(path, "?value")}
          FILTER (?value NOT IN (${terms})) } }`;
    }

    case "sh:RangeConstraintComponent": {
      const cast = `<${XSD_DECIMAL}>(?value)`;
      const decimal = (n: number): string => `"${String(n)}"^^<${XSD_DECIMAL}>`;
      const bounds = [
        c.min !== undefined ? `${cast} < ${decimal(c.min)}` : null,
        c.max !== undefined ? `${cast} > ${decimal(c.max)}` : null,
      ].filter((b): b is string => b !== null);
      if (bounds.length === 0) {
        throw new ShaclError("sh:RangeConstraintComponent needs a min, a max, or both");
      }
      return `SELECT ?focus ?value WHERE { GRAPH <${graph}> { ${target}
          ${pathPattern(path, "?value")}
          FILTER (!isNumeric(?value) || ${bounds.join(" || ")}) } }`;
    }

    case "sh:ClassConstraintComponent":
      return `SELECT ?focus ?value WHERE { GRAPH <${graph}> { ${target}
          ${pathPattern(path, "?value")}
          FILTER NOT EXISTS {
            ?value <${RDF_TYPE}>/<${RDFS_SUBCLASS_OF}>* ${sparqlIri(c.class)} } } }`;

    // Exhaustiveness: TypeScript refuses to compile if `Constraint` grows a member
    // this switch does not handle, so an unimplemented component is a build error,
    // never a silently-skipped check.
    default: {
      const exhaustive: never = c;
      throw new ShaclError(
        `unsupported SHACL constraint component: "${(exhaustive as Constraint).component}"`,
      );
    }
  }
}
