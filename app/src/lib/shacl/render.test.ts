// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";

import { parse, Store } from "oxigraph";
import { describe, expect, it } from "vitest";

import { skolemise } from "../rdf/skolem";
import { constraintText, renderShape, renderShapeToQuads, type ShapeRow } from "./render";
import { ShaclError, type PathSpec } from "./constraints";

interface SeedRule {
  id: string;
  targetKind: string;
  targetLabel: string;
  path: string;
  severity: "violation" | "warning";
  constraint: string;
  message: string;
  source?: string;
  note?: string;
}

const SEED_PATH = path.join(import.meta.dirname, "../../../seed/data/governance.json");

function seededRows(): ShapeRow[] {
  const data = JSON.parse(readFileSync(SEED_PATH, "utf-8")) as { rules: SeedRule[] };
  return data.rules.map((r) => ({
    id: r.id,
    targetKind: r.targetKind,
    targetLabel: r.targetLabel,
    path: r.path,
    severity: r.severity,
    constraint: r.constraint,
    message: r.message,
    source: r.source ?? null,
    note: r.note ?? null,
  }));
}

describe("renderShape", () => {
  it("renders all seven seeded shapes to Turtle oxigraph can parse", () => {
    const rows = seededRows();
    expect(rows).toHaveLength(7);
    for (const row of rows) {
      const turtle = renderShape(row);
      const store = new Store();
      expect(() => {
        store.load(turtle, {
          format: "text/turtle",
          base_iri: "https://ont.bellbird.coffee/",
        });
      }).not.toThrow();
      expect(store.size).toBeGreaterThan(0);
    }
  });

  it("round-trips a rendered shape through parse and skolemise without loss", () => {
    const row = seededRows().find((r) => r.id === "ComponentOwnerShape");
    if (!row) throw new Error("fixture missing ComponentOwnerShape");
    const turtle = renderShape(row);
    const quads = parse(turtle, {
      format: "text/turtle",
      base_iri: "https://ont.bellbird.coffee/",
    });
    const before = quads.length;

    const shapeIri = "https://ont.bellbird.coffee/ComponentOwnerShape";
    const skolemised = renderShapeToQuads(row);
    // Same triples as calling parse + skolemise by hand — WASM `Quad` objects
    // wrap distinct pointers even when equal, so compare by lexical form.
    const nquads = (qs: typeof skolemised): string[] =>
      qs
        .map((q) => `${q.subject.value} ${q.predicate.value} ${q.object.value}`)
        .sort((a, b) => a.localeCompare(b));
    expect(nquads(skolemised)).toEqual(nquads(skolemise(quads, shapeIri)));

    // Same triple count: skolemisation renames terms, it does not drop or add any.
    expect(skolemised).toHaveLength(before);
    // No blank node survives.
    for (const q of skolemised) {
      expect(q.subject.termType).not.toBe("BlankNode");
      expect(q.object.termType).not.toBe("BlankNode");
    }
    // The nested inversePath blank node mints exactly the §6.4 path.
    const mintedIris = skolemised.flatMap((q) => [q.subject.value, q.object.value]);
    expect(mintedIris).toContain(`${shapeIri}/property`);
    expect(mintedIris).toContain(`${shapeIri}/property/path`);

    // Idempotent: skolemising already-skolemised quads is a no-op (task 3's claim,
    // re-checked here against this module's actual output rather than a hand-built
    // fixture).
    expect(skolemise(skolemised, shapeIri)).toHaveLength(before);
  });

  it("throws on a constraint it cannot express", () => {
    const row: ShapeRow = {
      id: "BogusShape",
      targetKind: "field",
      targetLabel: "Field",
      path: "classification",
      severity: "violation",
      constraint: "sh:path bellbird:classification · sh:qualifiedValueShape [ ]",
      message: "nope",
      source: null,
      note: null,
    };
    expect(() => renderShape(row)).toThrow(ShaclError);
  });

  // The five components no seeded shape uses (only sh:minCount/sh:hasValue are
  // seeded) — a shape authored through the rule drawer with one of these must
  // still render to Turtle oxigraph can parse.
  it.each([
    ["sh:maxCount 3", "#maxCount> 3"],
    ["sh:datatype xsd:string", "#datatype> <http://www.w3.org/2001/XMLSchema#string>"],
    ['sh:pattern "^[A-Z]+$"', '#pattern> "^[A-Z]+$"'],
    ['sh:in ( "a" "b" )', "#in> ("],
    ["sh:class bellbird:Widget", "#class> <https://ont.bellbird.coffee/Widget>"],
    ["sh:minInclusive 1", "#minInclusive> 1"],
    ["sh:maxInclusive 10", "#maxInclusive> 10"],
    ["sh:minInclusive 1 sh:maxInclusive 10", "#minInclusive> 1"],
  ])("renders %s to Turtle oxigraph can parse", (clause, expectedFragment) => {
    const row: ShapeRow = {
      id: "OtherComponentShape",
      targetKind: "field",
      targetLabel: "Field",
      path: "classification",
      severity: "violation",
      constraint: `sh:path bellbird:classification · ${clause}`,
      message: "nope",
      source: null,
      note: null,
    };
    const turtle = renderShape(row);
    expect(turtle).toContain(expectedFragment);
    const store = new Store();
    expect(() => {
      store.load(turtle, {
        format: "text/turtle",
        base_iri: "https://ont.bellbird.coffee/",
      });
    }).not.toThrow();
  });
});

describe("constraintText", () => {
  const path: PathSpec = { predicate: "https://ont.bellbird.coffee/p", inverse: false };

  it.each([
    [
      { component: "sh:MinCountConstraintComponent", minCount: 1 } as const,
      "sh:minCount 1",
    ],
    [
      { component: "sh:MaxCountConstraintComponent", maxCount: 3 } as const,
      "sh:maxCount 3",
    ],
    [
      { component: "sh:HasValueConstraintComponent", hasValue: "x" } as const,
      'sh:hasValue "x"',
    ],
    [
      {
        component: "sh:DatatypeConstraintComponent",
        datatype: "http://www.w3.org/2001/XMLSchema#string",
      } as const,
      "sh:datatype <http://www.w3.org/2001/XMLSchema#string>",
    ],
    [
      { component: "sh:PatternConstraintComponent", pattern: "^a$" } as const,
      'sh:pattern "^a$"',
    ],
    [
      { component: "sh:InConstraintComponent", in: ["a", "b"] } as const,
      'sh:in ( "a" "b" )',
    ],
    [
      { component: "sh:ClassConstraintComponent", class: "https://x/Widget" } as const,
      "sh:class <https://x/Widget>",
    ],
    [{ component: "sh:RangeConstraintComponent", min: 1 } as const, "sh:minInclusive 1"],
    [
      { component: "sh:RangeConstraintComponent", max: 10 } as const,
      "sh:maxInclusive 10",
    ],
    [
      { component: "sh:RangeConstraintComponent", min: 1, max: 10 } as const,
      "sh:minInclusive 1 ; sh:maxInclusive 10",
    ],
  ])("renders %j to display text", (constraint, expected) => {
    expect(constraintText(path, constraint)).toContain(expected);
  });

  it("renders an inverse path with sh:inversePath", () => {
    const inv: PathSpec = { predicate: "https://ont.bellbird.coffee/p", inverse: true };
    expect(
      constraintText(inv, { component: "sh:MinCountConstraintComponent", minCount: 1 }),
    ).toContain("[ sh:inversePath <https://ont.bellbird.coffee/p> ]");
  });
});
