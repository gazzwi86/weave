// @vitest-environment node
import { describe, expect, it } from "vitest";

import { compileShape, expandCurie, ShaclError, type ShapeRow } from "./shapes";

const row = (over: Partial<ShapeRow> = {}): ShapeRow => ({
  id: "TestShape",
  target_kind: "dataset",
  severity: "violation",
  constraint_: "sh:path bellbird:dataClassification · sh:minCount 1",
  message: "must be classified",
  ...over,
});

describe("expandCurie", () => {
  it("expands a known prefix and passes an angle-bracketed IRI through", () => {
    expect(expandCurie("S", "bellbird:masking")).toBe(
      "https://ont.bellbird.coffee/masking",
    );
    expect(expandCurie("S", "weave:kindId")).toBe("https://weave.io/ontology/kindId");
    expect(expandCurie("S", "<urn:x>")).toBe("urn:x");
  });

  it("throws on an unknown prefix rather than inventing a namespace", () => {
    expect(() => expandCurie("S", "nope:thing")).toThrow(ShaclError);
    expect(() => expandCurie("S", "bare")).toThrow(/unknown prefix/);
  });
});

describe("compileShape", () => {
  it("compiles the seeded min-count shape", () => {
    expect(compileShape(row())).toEqual({
      id: "TestShape",
      targetKind: "dataset",
      path: {
        predicate: "https://ont.bellbird.coffee/dataClassification",
        inverse: false,
      },
      severity: "Violation",
      constraint: { component: "sh:MinCountConstraintComponent", minCount: 1 },
      message: "must be classified",
    });
  });

  it("compiles an inverse path", () => {
    const shape = compileShape(
      row({
        constraint_: "sh:path [ sh:inversePath bellbird:assignment ] · sh:minCount 1",
      }),
    );
    expect(shape.path).toEqual({
      predicate: "https://ont.bellbird.coffee/assignment",
      inverse: true,
    });
  });

  it("compiles sh:hasValue", () => {
    const shape = compileShape(
      row({ constraint_: 'sh:path bellbird:masking · sh:hasValue "tokenised"' }),
    );
    expect(shape.constraint).toEqual({
      component: "sh:HasValueConstraintComponent",
      hasValue: "tokenised",
    });
  });

  it("maps all three sh:severity values", () => {
    expect(compileShape(row({ severity: "violation" })).severity).toBe("Violation");
    expect(compileShape(row({ severity: "warning" })).severity).toBe("Warning");
    // Unreachable from seeded data (the CHECK forbids it) — MAY -> sh:Info per §7.
    expect(compileShape(row({ severity: "info" })).severity).toBe("Info");
    expect(() => compileShape(row({ severity: "critical" }))).toThrow(/severity/);
  });

  it("FAILS LOUDLY on a constraint component it does not implement", () => {
    // The whole point: silently ignoring one of these would report conformance that
    // was never checked.
    for (const c of [
      "sh:path bellbird:x · sh:maxCount 3",
      "sh:path bellbird:x · sh:datatype xsd:string",
      "sh:path bellbird:x · sh:class bellbird:Thing",
      "sh:path bellbird:x · sh:pattern '^a'",
      "sh:path bellbird:x · sh:hasValue bellbird:tokenised",
    ]) {
      expect(() => compileShape(row({ constraint_: c }))).toThrow(
        /unsupported SHACL constraint component/,
      );
    }
  });

  it("FAILS LOUDLY on a path form it does not implement", () => {
    for (const c of [
      "sh:path ( bellbird:a bellbird:b ) · sh:minCount 1",
      "sh:path [ sh:alternativePath ( bellbird:a bellbird:b ) ] · sh:minCount 1",
      "sh:path [ sh:zeroOrMorePath bellbird:a ] · sh:minCount 1",
    ]) {
      expect(() => compileShape(row({ constraint_: c }))).toThrow(/unsupported sh:path/);
    }
  });

  it("rejects a constraint string that is not exactly path + one constraint", () => {
    expect(() => compileShape(row({ constraint_: "sh:minCount 1" }))).toThrow(/expected/);
    expect(() =>
      compileShape(
        row({ constraint_: "sh:path bellbird:a · sh:minCount 1 · sh:maxCount 2" }),
      ),
    ).toThrow(/expected/);
  });
});
