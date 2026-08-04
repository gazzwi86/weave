/**
 * `ShapeRow` (the seed/backfill row shape — `constraint_`'s human-readable
 * mini-language, unchanged from `shapes.ts`) → SHACL Turtle (axioms-and-reasoner.md
 * §6.3, §6.4, Phase 1 task 4).
 *
 * This is the ONE code path `seed.mjs` and `scripts/backfill-shapes.mjs` share
 * (task 6), so seed and backfill can never disagree about what a shape means.
 * Pure and DB-free: no store access, so it cannot resolve a `KindId` to the
 * `owl:Class` IRI `validate.ts`'s `targetClass()` resolves dynamically at
 * validation time. Design choice, not yet reviewed against task 7: encode the
 * `KindId` as `https://weave.io/ontology/kind/{targetKind}` under `sh:targetClass`
 * — a real SHACL predicate, but a Weave-private IRI space for the object, since
 * kinds have no `owl:Class` IRI of their own. `parse.ts` (task 7) is the one place
 * that has to agree with this convention; flag it there if it does not fit.
 *
 * `targetLabel`, `source` and `note` are Weave UI metadata, not SHACL vocabulary,
 * and are not modelled by any of the seven constraint components — they round-trip
 * through custom `https://weave.io/ontology/{targetLabel,source,note}` predicates
 * on the shape IRI itself (never inside the `sh:property` blank node, which is
 * real SHACL and stays exactly that).
 *
 * Blank nodes here (`sh:property […]`, and `sh:path [ sh:inversePath … ]` for an
 * inverse path) are real blank nodes coming OUT of `renderShape` itself.
 * `renderShapeToQuads` is the one function that turns a row all the way into
 * skolemised quads (parse then `skolemise`, lib/rdf/skolem.ts) — the single call
 * `seed.mjs` and `scripts/backfill-shapes.mjs` both make, so they cannot disagree
 * about the parse-and-skolemise half either, not just the Turtle text.
 */
import { parse } from "oxigraph";
import type { Quad } from "oxigraph";

import { skolemise } from "../rdf/skolem.ts";
import type { Constraint, PathSpec } from "./constraints.ts";
import { ShaclError } from "./constraints.ts";

const SH = "http://www.w3.org/ns/shacl#";
const WV = "https://weave.io/ontology/";

/**
 * Prefixes the seeded `constraint` mini-language uses. Duplicated from
 * `shapes.ts` on purpose (task 2's header explains why: `shapes.ts` dies whole
 * in task 7, so nothing outside this file depends on the duplicate surviving).
 */
const PREFIXES = new Map<string, string>([
  ["bellbird", "https://ont.bellbird.coffee/"],
  ["rdf", "http://www.w3.org/1999/02/22-rdf-syntax-ns#"],
  ["rdfs", "http://www.w3.org/2000/01/rdf-schema#"],
  ["sh", SH],
  ["skos", "http://www.w3.org/2004/02/skos/core#"],
  ["weave", WV],
  ["xsd", "http://www.w3.org/2001/XMLSchema#"],
]);

/** The seed/backfill row shape. Moves here from `shapes.ts` when it dies (task 7). */
export interface ShapeRow {
  id: string;
  targetKind: string;
  targetLabel: string;
  path: string;
  severity: "violation" | "warning";
  /** The `sh:path … · <constraint clause>` mini-language string. */
  constraint: string;
  message: string;
  source: string | null;
  note: string | null;
}

function expandCurie(shapeId: string, token: string): string {
  if (token.startsWith("<") && token.endsWith(">")) return token.slice(1, -1);
  const colon = token.indexOf(":");
  const namespace = PREFIXES.get(token.slice(0, colon));
  if (namespace === undefined) {
    throw new ShaclError(`${shapeId}: unknown prefix in "${token}"`);
  }
  return namespace + token.slice(colon + 1);
}

const INVERSE_PATH_RE = /^sh:path\s*\[\s*sh:inversePath\s+([^\s[\]]+)\s*\]$/;
const DIRECT_PATH_RE = /^sh:path\s+([^\s[\]]+)$/;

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

const MIN_COUNT_RE = /^sh:minCount\s+(\d+)$/;
const MAX_COUNT_RE = /^sh:maxCount\s+(\d+)$/;
const HAS_VALUE_RE = /^sh:hasValue\s+"([^"]*)"$/;
const DATATYPE_RE = /^sh:datatype\s+([^\s[\]]+)$/;
const PATTERN_RE = /^sh:pattern\s+"([^"]*)"$/;
// No leading/trailing \s* around the capture: IN_ITEM_RE pulls quoted members
// out of it regardless of surrounding whitespace, and \s*(.*)\s* between the
// same two literal chars is a classic ReDoS shape (space matches both \s and .).
const IN_RE = /^sh:in\s+\((.*)\)$/;
const IN_ITEM_RE = /"([^"]*)"/g;
const MIN_INCLUSIVE_RE = /sh:minInclusive\s+(-?\d+(?:\.\d+)?)/;
const MAX_INCLUSIVE_RE = /sh:maxInclusive\s+(-?\d+(?:\.\d+)?)/;
const CLASS_RE = /^sh:class\s+([^\s[\]]+)$/;

/**
 * The mini-language's second clause → one of the seven components. Widened
 * from `shapes.ts`'s two (§8.2): every seeded shape today still only uses
 * `sh:minCount`/`sh:hasValue`, but a shape authored through the rule drawer's
 * other five components must render, not just validate.
 */
function parseConstraint(shapeId: string, clause: string): Constraint {
  const min = MIN_COUNT_RE.exec(clause);
  if (min)
    return { component: "sh:MinCountConstraintComponent", minCount: Number(min[1]) };

  const max = MAX_COUNT_RE.exec(clause);
  if (max)
    return { component: "sh:MaxCountConstraintComponent", maxCount: Number(max[1]) };

  const has = HAS_VALUE_RE.exec(clause);
  if (has) return { component: "sh:HasValueConstraintComponent", hasValue: has[1] };

  const datatype = DATATYPE_RE.exec(clause);
  if (datatype) {
    return {
      component: "sh:DatatypeConstraintComponent",
      datatype: expandCurie(shapeId, datatype[1]),
    };
  }

  const pattern = PATTERN_RE.exec(clause);
  if (pattern) return { component: "sh:PatternConstraintComponent", pattern: pattern[1] };

  const inClause = IN_RE.exec(clause);
  if (inClause) {
    const members = [...inClause[1].matchAll(IN_ITEM_RE)].map((m) => m[1]);
    return { component: "sh:InConstraintComponent", in: members };
  }

  const cls = CLASS_RE.exec(clause);
  if (cls)
    return {
      component: "sh:ClassConstraintComponent",
      class: expandCurie(shapeId, cls[1]),
    };

  const minInc = MIN_INCLUSIVE_RE.exec(clause);
  const maxInc = MAX_INCLUSIVE_RE.exec(clause);
  if (minInc ?? maxInc) {
    return {
      component: "sh:RangeConstraintComponent",
      ...(minInc ? { min: Number(minInc[1]) } : {}),
      ...(maxInc ? { max: Number(maxInc[1]) } : {}),
    };
  }

  throw new ShaclError(
    `${shapeId}: unsupported SHACL constraint component — "${clause}". ` +
      `Supported: sh:minCount, sh:maxCount, sh:hasValue, sh:datatype, sh:pattern, ` +
      `sh:in, sh:minInclusive/sh:maxInclusive, sh:class.`,
  );
}

// Turtle string-literal escaping: `\`, `"`, and the control characters that
// cannot appear literally inside a short `"…"` string.
function turtleLiteral(value: string): string {
  return `"${value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")}"`;
}

function pathTurtle(path: PathSpec): string {
  return path.inverse
    ? `[ <${SH}inversePath> <${path.predicate}> ]`
    : `<${path.predicate}>`;
}

function constraintTurtle(c: Constraint): string {
  switch (c.component) {
    case "sh:MinCountConstraintComponent":
      return `<${SH}minCount> ${String(c.minCount)}`;
    case "sh:MaxCountConstraintComponent":
      return `<${SH}maxCount> ${String(c.maxCount)}`;
    case "sh:HasValueConstraintComponent":
      return `<${SH}hasValue> ${turtleLiteral(c.hasValue)}`;
    case "sh:DatatypeConstraintComponent":
      return `<${SH}datatype> <${c.datatype}>`;
    case "sh:PatternConstraintComponent":
      return `<${SH}pattern> ${turtleLiteral(c.pattern)}`;
    case "sh:InConstraintComponent":
      return `<${SH}in> ( ${c.in.map(turtleLiteral).join(" ")} )`;
    case "sh:RangeConstraintComponent": {
      const parts = [
        c.min !== undefined ? `<${SH}minInclusive> ${String(c.min)}` : null,
        c.max !== undefined ? `<${SH}maxInclusive> ${String(c.max)}` : null,
      ].filter((p): p is string => p !== null);
      if (parts.length === 0) {
        throw new ShaclError("sh:RangeConstraintComponent needs a min, a max, or both");
      }
      return parts.join(" ;\n      ");
    }
    case "sh:ClassConstraintComponent":
      return `<${SH}class> <${c.class}>`;
    default: {
      const exhaustive: never = c;
      throw new ShaclError(
        `unsupported SHACL constraint component: "${(exhaustive as Constraint).component}"`,
      );
    }
  }
}

const SEVERITY_TERM: Record<ShapeRow["severity"], string> = {
  violation: `${SH}Violation`,
  warning: `${SH}Warning`,
}; // no `info` here: `shacl_shape.severity` (and `axiom.severity`) never carries it.

/** `bellbird:{id}` (axioms-and-reasoner.md §6.4's own example): the base every
 *  blank node in a rendered shape skolemises underneath. */
export function shapeIri(id: string): string {
  return `https://ont.bellbird.coffee/${id}`;
}

const SHAPE_IRI_PREFIX = "https://ont.bellbird.coffee/";

/**
 * `shapeIri`'s inverse: the bare `shacl_shape.id`-shaped string a `sh:sourceShape`
 * IRI carries. External surfaces that named a shape by its bare id before task 7
 * widened `sh:sourceShape` to a full IRI (the entities API's `EntityViolation`,
 * `src/lib/store/graph.ts`) call this to keep their contract unchanged — the
 * `sh:sourceShape` IRI itself, everywhere else, is the one true identifier now.
 */
export function shapeId(iri: string): string {
  return iri.startsWith(SHAPE_IRI_PREFIX) ? iri.slice(SHAPE_IRI_PREFIX.length) : iri;
}

/**
 * A `PathSpec` + `Constraint` → the mini-language display string
 * `governance.ts`'s `Rule.constraint` carried before the RDF migration
 * (task 8): `"sh:path <iri> · sh:minCount 1"`, etc. Absolute IRIs, not the
 * curies the original seed text used — the RDF this reads back has no memory
 * of which prefix a shape was originally authored with, and no reader
 * (`docs/standards/semantic-web.md`) pins the curie form.
 */
export function constraintText(path: PathSpec, c: Constraint): string {
  const pathText = path.inverse
    ? `[ sh:inversePath <${path.predicate}> ]`
    : `<${path.predicate}>`;
  const clause = ((): string => {
    switch (c.component) {
      case "sh:MinCountConstraintComponent":
        return `sh:minCount ${String(c.minCount)}`;
      case "sh:MaxCountConstraintComponent":
        return `sh:maxCount ${String(c.maxCount)}`;
      case "sh:HasValueConstraintComponent":
        return `sh:hasValue "${c.hasValue}"`;
      case "sh:DatatypeConstraintComponent":
        return `sh:datatype <${c.datatype}>`;
      case "sh:PatternConstraintComponent":
        return `sh:pattern "${c.pattern}"`;
      case "sh:InConstraintComponent": {
        const members = c.in.map((v) => JSON.stringify(v)).join(" ");
        return `sh:in ( ${members} )`;
      }
      case "sh:ClassConstraintComponent":
        return `sh:class <${c.class}>`;
      case "sh:RangeConstraintComponent": {
        const parts = [
          c.min !== undefined ? `sh:minInclusive ${String(c.min)}` : null,
          c.max !== undefined ? `sh:maxInclusive ${String(c.max)}` : null,
        ].filter((p): p is string => p !== null);
        return parts.join(" ; ");
      }
      default: {
        const exhaustive: never = c;
        throw new ShaclError(
          `unsupported SHACL constraint component: "${(exhaustive as Constraint).component}"`,
        );
      }
    }
  })();
  return `sh:path ${pathText} · ${clause}`;
}

/** Renders one row to SHACL Turtle. Throws `ShaclError` on a constraint it
 *  cannot express — never silently drops one. */
export function renderShape(row: ShapeRow): string {
  const clauses = row.constraint.split("·").map((c) => c.trim());
  if (clauses.length !== 2) {
    throw new ShaclError(
      `${row.id}: expected "sh:path … · <constraint>", got "${row.constraint}"`,
    );
  }
  const path = parsePath(row.id, clauses[0]);
  const constraint = parseConstraint(row.id, clauses[1]);
  const lines = [
    `<${shapeIri(row.id)}>`,
    `  a <${SH}NodeShape> ;`,
    `  <${SH}targetClass> <${WV}kind/${row.targetKind}> ;`,
    `  <${SH}property> [`,
    `    <${SH}path> ${pathTurtle(path)} ;`,
    `    ${constraintTurtle(constraint)} ;`,
    `    <${SH}severity> <${SEVERITY_TERM[row.severity]}> ;`,
    `    <${SH}message> ${turtleLiteral(row.message)} ;`,
    `  ] ;`,
    `  <${WV}targetLabel> ${turtleLiteral(row.targetLabel)} ;`,
  ];
  if (row.source !== null) lines.push(`  <${WV}source> ${turtleLiteral(row.source)} ;`);
  if (row.note !== null) lines.push(`  <${WV}note> ${turtleLiteral(row.note)} ;`);
  lines[lines.length - 1] = lines[lines.length - 1].replace(/ ;$/, " .");
  return lines.join("\n");
}

/**
 * `renderShape` then `oxigraph.parse` then `skolemise`, in one call. The single
 * function `seed.mjs` and `scripts/backfill-shapes.mjs` both use (task 6): every
 * quad it returns is graph-free (callers assign the target `urn:weave:policy:*`
 * graph themselves via `addQuads`) and blank-node-free.
 */
export function renderShapeToQuads(row: ShapeRow): Quad[] {
  const turtle = renderShape(row);
  const quads = parse(turtle, { format: "text/turtle", base_iri: shapeIri(row.id) });
  return skolemise(quads, shapeIri(row.id));
}
