/**
 * SHACL RDF (a policy `Store`) → `CompiledShape[]`, the reverse of `render.ts`
 * (axioms-and-reasoner.md §6.3, §8.2, Phase 1 task 7).
 *
 * Same closed list as `constraints.ts`'s `Constraint`, same loud failure as
 * `shapes.ts` used to be: a `sh:NodeShape` this module cannot fully read
 * throws `ShaclError` rather than being silently skipped. `validateShape`
 * (validate.ts) needs nothing else from this widening — the seven-component
 * SPARQL already lives in `constraints.ts`.
 *
 * `sh:targetClass` RECONCILIATION (flagged in render.ts's header as needing a
 * decision here): `render.ts` encodes a shape's `KindId` as
 * `https://weave.io/ontology/kind/{targetKind}` under `sh:targetClass`, a
 * Weave-private IRI space (kinds have no `owl:Class` IRI of their own).
 * `validate.ts`'s `targetClass()` resolves a BARE `KindId` string to the real
 * `owl:Class` IRI dynamically, via the graph's `weave:kindId` predicate — that
 * function is untouched by this phase. So this module strips the
 * `https://weave.io/ontology/kind/` prefix back off, recovering the same bare
 * `KindId` string `shapes.ts`'s `target_kind` column always was. Anything
 * else under `sh:targetClass` (an IRI outside this prefix) is a shape this
 * validator did not write and cannot resolve — loud failure, not a guess.
 */
import type { Store, Term } from "oxigraph";

import { query } from "../sparql/store";
import { ShaclError, type Constraint, type PathSpec } from "./constraints";

const SH = "http://www.w3.org/ns/shacl#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const WV = "https://weave.io/ontology/";
const KIND_PREFIX = `${WV}kind/`;

/** `sh:severity`, 1:1 with the standard's three values (.SPEC.md §6, §7). Moves
 *  here from `shapes.ts` when it dies. */
export type Severity = "Violation" | "Warning" | "Info";

const SEVERITY_TERM: Record<string, Severity> = {
  [`${SH}Violation`]: "Violation",
  [`${SH}Warning`]: "Warning",
  [`${SH}Info`]: "Info",
};

/** Moves here from `shapes.ts` when it dies: `id` is now the shape IRI, not a
 *  bare `shacl_shape.id`. */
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

function bindings(store: Store, sparql: string): Map<string, Term>[] {
  return query(sparql, store) as Map<string, Term>[];
}

const NUMERIC_RE = /^-?\d+(?:\.\d+)?$/;
function numeric(shapeIri: string, term: Term, label: string): number {
  if (!NUMERIC_RE.test(term.value)) {
    throw new ShaclError(`${shapeIri}: ${label} is not numeric`);
  }
  return Number(term.value);
}

/** Every triple with `prop` as subject, as a `predicate -> first value` lookup
 *  — the property node is a real IRI post-skolemise, never a blank node. */
function propertyTriples(store: Store, prop: string): Map<string, Term> {
  // GRAPH ?g, unbound: `loadPolicyStore` (sparql/branch.ts) materialises every
  // policy document under one named graph IRI, never the default graph, so a
  // pattern without a GRAPH wrapper matches the empty default graph instead.
  const rows = bindings(store, `SELECT ?p ?o WHERE { GRAPH ?g { <${prop}> ?p ?o } }`);
  const byPredicate = new Map<string, Term>();
  for (const row of rows) {
    const p = row.get("p")?.value;
    const o = row.get("o");
    if (p === undefined || o === undefined) continue;
    // Every predicate this module reads off a property node is single-valued
    // except sh:in, which is walked separately as an RDF list — first-wins is
    // fine for the rest.
    if (!byPredicate.has(p)) byPredicate.set(p, o);
  }
  return byPredicate;
}

function parsePath(store: Store, shapeIri: string, prop: string): PathSpec {
  const rows = bindings(
    store,
    `SELECT ?path ?inv WHERE { GRAPH ?g {
    <${prop}> <${SH}path> ?path .
    OPTIONAL { ?path <${SH}inversePath> ?inv }
  } }`,
  );
  if (rows.length === 0) throw new ShaclError(`${shapeIri}: sh:property has no sh:path`);
  const row = rows[0];
  const inv = row.get("inv")?.value;
  if (inv !== undefined) return { predicate: inv, inverse: true };
  const direct = row.get("path")?.value;
  if (direct !== undefined) return { predicate: direct, inverse: false };
  throw new ShaclError(`${shapeIri}: sh:property has no sh:path`);
}

/** Walks an `rdf:first`/`rdf:rest` list from `head` to `rdf:nil`, in order.
 *  `sh:in`'s only reader — the sole RDF list this engine ever parses. */
function walkList(store: Store, head: string): string[] {
  const items: string[] = [];
  let node = head;
  const seen = new Set<string>();
  while (node !== `${RDF}nil`) {
    if (seen.has(node)) throw new ShaclError(`sh:in list is cyclic at <${node}>`);
    seen.add(node);
    const rows = bindings(
      store,
      `SELECT ?first ?rest WHERE { GRAPH ?g { <${node}> <${RDF}first> ?first ; <${RDF}rest> ?rest } }`,
    );
    if (rows.length === 0) throw new ShaclError(`sh:in list is malformed at <${node}>`);
    const row = rows[0];
    const first = row.get("first")?.value;
    const rest = row.get("rest")?.value;
    if (first === undefined || rest === undefined) {
      throw new ShaclError(`sh:in list is malformed at <${node}>`);
    }
    items.push(first);
    node = rest;
  }
  return items;
}

/**
 * The one property node's non-path/severity/message predicates → a
 * `Constraint`. Widened from `shapes.ts`'s two to `constraints.ts`'s seven —
 * the reverse of `render.ts`'s `constraintTurtle`.
 */
function parseConstraint(store: Store, shapeIri: string, prop: string): Constraint {
  const props = propertyTriples(store, prop);
  const one = (pred: string): Term | undefined => props.get(pred);

  const minCount = one(`${SH}minCount`);
  if (minCount) {
    return {
      component: "sh:MinCountConstraintComponent",
      minCount: numeric(shapeIri, minCount, "sh:minCount"),
    };
  }
  const maxCount = one(`${SH}maxCount`);
  if (maxCount) {
    return {
      component: "sh:MaxCountConstraintComponent",
      maxCount: numeric(shapeIri, maxCount, "sh:maxCount"),
    };
  }
  const hasValue = one(`${SH}hasValue`);
  if (hasValue)
    return { component: "sh:HasValueConstraintComponent", hasValue: hasValue.value };

  const datatype = one(`${SH}datatype`);
  if (datatype)
    return { component: "sh:DatatypeConstraintComponent", datatype: datatype.value };

  const pattern = one(`${SH}pattern`);
  if (pattern)
    return { component: "sh:PatternConstraintComponent", pattern: pattern.value };

  const inHead = one(`${SH}in`);
  if (inHead)
    return { component: "sh:InConstraintComponent", in: walkList(store, inHead.value) };

  const cls = one(`${SH}class`);
  if (cls) return { component: "sh:ClassConstraintComponent", class: cls.value };

  const minInclusive = one(`${SH}minInclusive`);
  const maxInclusive = one(`${SH}maxInclusive`);
  if (minInclusive ?? maxInclusive) {
    return {
      component: "sh:RangeConstraintComponent",
      ...(minInclusive
        ? { min: numeric(shapeIri, minInclusive, "sh:minInclusive") }
        : {}),
      ...(maxInclusive
        ? { max: numeric(shapeIri, maxInclusive, "sh:maxInclusive") }
        : {}),
    };
  }

  throw new ShaclError(
    `${shapeIri}: sh:property has no constraint component this engine reads. ` +
      `Supported: sh:minCount, sh:maxCount, sh:hasValue, sh:datatype, sh:pattern, ` +
      `sh:in, sh:minInclusive/sh:maxInclusive, sh:class.`,
  );
}

function parseSeverity(shapeIri: string, term: Term | undefined): Severity {
  const mapped = term && SEVERITY_TERM[term.value];
  if (mapped === undefined) {
    throw new ShaclError(`${shapeIri}: unknown or missing sh:severity`);
  }
  return mapped;
}

/**
 * Every `sh:NodeShape` in the store → one `CompiledShape`. Pure over the
 * `Store` it is handed (no DB access — `loadPolicyStore`, sparql/branch.ts,
 * does the reading), so a shape the RDF encodes wrong throws here rather than
 * downstream in a SPARQL query.
 */
export function parseShapes(policy: Store): CompiledShape[] {
  const rows = bindings(
    policy,
    `SELECT ?shape ?targetClass ?prop ?severity ?message WHERE { GRAPH ?g {
       ?shape a <${SH}NodeShape> ;
              <${SH}targetClass> ?targetClass ;
              <${SH}property> ?prop .
       ?prop <${SH}severity> ?severity ;
             <${SH}message> ?message .
     } } ORDER BY ?shape`,
  );
  return rows.map((row) => {
    const shapeIri = row.get("shape")?.value;
    const targetClassIri = row.get("targetClass")?.value;
    const prop = row.get("prop")?.value;
    if (shapeIri === undefined || targetClassIri === undefined || prop === undefined) {
      throw new ShaclError("malformed sh:NodeShape in policy store");
    }
    if (!targetClassIri.startsWith(KIND_PREFIX)) {
      throw new ShaclError(
        `${shapeIri}: sh:targetClass <${targetClassIri}> is not a <${KIND_PREFIX}…> kind IRI`,
      );
    }
    const message = row.get("message")?.value;
    if (message === undefined)
      throw new ShaclError(`${shapeIri}: sh:property has no sh:message`);
    return {
      id: shapeIri,
      targetKind: targetClassIri.slice(KIND_PREFIX.length),
      path: parsePath(policy, shapeIri, prop),
      severity: parseSeverity(shapeIri, row.get("severity")),
      constraint: parseConstraint(policy, shapeIri, prop),
      message,
    };
  });
}

/** `weave:targetLabel`/`source`/`note` off a shape IRI — UI-only metadata
 *  (render.ts's header), not SHACL vocabulary, so `parseShapes`/`CompiledShape`
 *  (validate.ts's whole surface) has no need of it. One query for every shape
 *  in the store, keyed by shape IRI — `governance.ts`'s read path is the only
 *  caller. */
export interface ShapeMeta {
  targetLabel: string;
  source: string | null;
  note: string | null;
}

export function parseShapeMeta(policy: Store): Map<string, ShapeMeta> {
  const rows = bindings(
    policy,
    `SELECT ?shape ?targetLabel ?source ?note WHERE { GRAPH ?g {
       ?shape a <${SH}NodeShape> ;
              <${WV}targetLabel> ?targetLabel .
       OPTIONAL { ?shape <${WV}source> ?source }
       OPTIONAL { ?shape <${WV}note> ?note }
     } }`,
  );
  const meta = new Map<string, ShapeMeta>();
  for (const row of rows) {
    const shape = row.get("shape")?.value;
    const targetLabel = row.get("targetLabel")?.value;
    if (shape === undefined || targetLabel === undefined) continue;
    meta.set(shape, {
      targetLabel,
      source: row.get("source")?.value ?? null,
      note: row.get("note")?.value ?? null,
    });
  }
  return meta;
}

/**
 * A path's human-readable text, for display only — NEVER used to build a
 * `PathSpec` or execute a query. Handles the three shapes `sh:path` can take:
 * a single predicate, `[ sh:inversePath p ]`, or a SEQUENCE (a plain RDF list
 * of predicates, `sh:path ( p1 p2 )`) — the one path form `render.ts`/this
 * module's `parsePath` refuse to compile into an executable `PathSpec`
 * (§8.2: "they can be READ and rendered as text, but this executor … only
 * ever targets a single predicate"). A shape whose path is a sequence still
 * throws out of `parseShapes` (it cannot be validated); this function exists
 * so a future rule-listing UI can still show the reader something better than
 * a crash.
 */
export function pathText(store: Store, pathTerm: string): string {
  const rows = bindings(
    store,
    `SELECT ?inv ?first WHERE { GRAPH ?g {
       OPTIONAL { <${pathTerm}> <${SH}inversePath> ?inv }
       OPTIONAL { <${pathTerm}> <${RDF}first> ?first }
     } }`,
  );
  const inv = rows[0]?.get("inv")?.value;
  if (inv !== undefined) return `^${inv}`;
  const first = rows[0]?.get("first")?.value;
  if (first !== undefined) return walkList(store, pathTerm).join("/");
  return pathTerm;
}
