// @vitest-environment node
import { literal, namedNode, quad, Store } from "oxigraph";
import { afterAll, describe, expect, it } from "vitest";

import { getPool } from "../db/pool";
import { bootstrap } from "../sparql/projection";
import { compileShape, ShaclError, type ShapeRow } from "./shapes";
import {
  assertGraphIri,
  assertPathOccurs,
  assertPopulated,
  countTargets,
  targetClass,
  validateGraph,
  validateShape,
} from "./validate";

const G = "urn:weave:test:shacl";
const BB = "https://ont.bellbird.coffee/";
const WV = "https://weave.io/ontology/";
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";

const shape = (over: Partial<ShapeRow>): ShapeRow => ({
  id: "S",
  target_kind: "dataset",
  severity: "violation",
  constraint_: "sh:path bellbird:dataClassification · sh:minCount 1",
  message: "must be classified",
  ...over,
});

/**
 * A fixture graph small enough to reason about by hand: one passing and one failing
 * focus node per supported constraint component.
 */
function fixture(): Store {
  const store = new Store();
  const add = (s: string, p: string, o: string | { lit: string }): void => {
    store.add(
      quad(
        namedNode(s),
        namedNode(p),
        typeof o === "string" ? namedNode(o) : literal(o.lit),
        namedNode(G),
      ),
    );
  };
  for (const [cls, kind] of [
    ["Dataset", "dataset"],
    ["Task", "task"],
    ["Field", "field"],
  ]) {
    add(`${WV}${cls}`, `${WV}kindId`, { lit: kind });
  }
  // min-count: ds-ok is classified, ds-bad is not.
  add(`${BB}dataset/ok`, RDF_TYPE, `${WV}Dataset`);
  add(`${BB}dataset/ok`, `${BB}dataClassification`, { lit: "restricted" });
  add(`${BB}dataset/bad`, RDF_TYPE, `${WV}Dataset`);
  // inverse min-count: someone is assigned to task/ok, nobody to task/bad.
  add(`${BB}task/ok`, RDF_TYPE, `${WV}Task`);
  add(`${BB}task/bad`, RDF_TYPE, `${WV}Task`);
  add(`${BB}actor/lead`, `${BB}assignment`, `${BB}task/ok`);
  // has-value: field/ok is tokenised, field/bad is masked some other way.
  add(`${BB}field/ok`, RDF_TYPE, `${WV}Field`);
  add(`${BB}field/ok`, `${BB}masking`, { lit: "tokenised" });
  add(`${BB}field/bad`, RDF_TYPE, `${WV}Field`);
  add(`${BB}field/bad`, `${BB}masking`, { lit: "redacted" });
  return store;
}

describe("assertGraphIri", () => {
  it("accepts an absolute IRI and rejects anything that could break out of GRAPH <…>", () => {
    expect(() => {
      assertGraphIri("urn:weave:graph:main");
    }).not.toThrow();
    for (const bad of ["", "main", "urn:a b", "urn:a> } INSERT", 'urn:a"']) {
      expect(() => {
        assertGraphIri(bad);
      }).toThrow(ShaclError);
    }
  });
});

describe("assertPopulated", () => {
  it("refuses to call an empty graph conforming", () => {
    expect(() => {
      assertPopulated(new Store(), G);
    }).toThrow(/empty/);
    expect(() => {
      assertPopulated(fixture(), G);
    }).not.toThrow();
  });
});

describe("assertPathOccurs", () => {
  const compiled = (constraint_: string) => compileShape(shape({ constraint_ }));

  it("passes a path the graph actually asserts", () => {
    expect(() => {
      assertPathOccurs(
        fixture(),
        G,
        compiled("sh:path bellbird:dataClassification · sh:minCount 1"),
      );
    }).not.toThrow();
  });

  // The bug this exists for: every seeded shape used to check a predicate the model
  // had never contained, so the governance layer ran green while checking nothing
  // (docs/risks.md item 9). A shape nobody's data can satisfy OR violate is not a
  // control, and it must not look like a clean report.
  it("throws on a shape whose path nothing in the graph asserts", () => {
    expect(() => {
      assertPathOccurs(
        fixture(),
        G,
        compiled("sh:path bellbird:allergenMatrix · sh:minCount 1"),
      );
    }).toThrow(ShaclError);
    expect(() => {
      assertPathOccurs(
        fixture(),
        G,
        compiled("sh:path bellbird:allergenMatrix · sh:minCount 1"),
      );
    }).toThrow(/occurs zero times/);
  });

  it("counts an inverse path the same way — direction does not change occurrence", () => {
    expect(() => {
      assertPathOccurs(
        fixture(),
        G,
        compiled("sh:path [ sh:inversePath bellbird:assignment ] · sh:minCount 1"),
      );
    }).not.toThrow();
    expect(() => {
      assertPathOccurs(
        fixture(),
        G,
        compiled("sh:path [ sh:inversePath bellbird:owns ] · sh:minCount 1"),
      );
    }).toThrow(/occurs zero times/);
  });

  it("is enforced by validateShape, not just available to it", () => {
    expect(() =>
      validateShape(
        fixture(),
        G,
        compiled('sh:path bellbird:riskClassification · sh:hasValue "high"'),
      ),
    ).toThrow(/occurs zero times/);
  });
});

describe("targetClass", () => {
  it("resolves a KindId to its class", () => {
    expect(targetClass(fixture(), G, "dataset")).toBe(`${WV}Dataset`);
    expect(countTargets(fixture(), G, `${WV}Dataset`)).toBe(2);
  });

  it("throws when the graph does not define the kind, rather than reporting 0 targets", () => {
    expect(() => targetClass(fixture(), G, "component")).toThrow(/expected 1/);
  });
});

describe("validateShape", () => {
  const run = (row: Partial<ShapeRow>) =>
    validateShape(fixture(), G, compileShape(shape(row)));

  it("fails min-count on the node missing the property, and only that one", () => {
    const { report, results } = run({});
    expect(report).toEqual({ id: "S", severity: "Violation", targets: 2 });
    expect(results).toEqual([
      {
        focusNode: `${BB}dataset/bad`,
        resultPath: `${BB}dataClassification`,
        inversePath: false,
        value: null,
        resultSeverity: "Violation",
        sourceShape: "S",
        sourceConstraintComponent: "sh:MinCountConstraintComponent",
        resultMessage: "must be classified",
      },
    ]);
  });

  it("carries sh:severity through — a warning shape yields Warning results", () => {
    const { results } = run({
      target_kind: "task",
      severity: "warning",
      constraint_: "sh:path [ sh:inversePath bellbird:assignment ] · sh:minCount 1",
      message: "should have an owner",
    });
    expect(results.map((r) => [r.focusNode, r.resultSeverity, r.inversePath])).toEqual([
      [`${BB}task/bad`, "Warning", true],
    ]);
  });

  it("fails sh:hasValue on the node whose value differs", () => {
    const { results } = run({
      target_kind: "field",
      constraint_: 'sh:path bellbird:masking · sh:hasValue "tokenised"',
    });
    expect(results.map((r) => r.focusNode)).toEqual([`${BB}field/bad`]);
    expect(results[0].sourceConstraintComponent).toBe("sh:HasValueConstraintComponent");
  });

  it("reports no results when every target satisfies the shape", () => {
    const { results } = run({
      constraint_: "sh:path bellbird:dataClassification · sh:minCount 0",
    });
    expect(results).toEqual([]);
  });
});

// Integration — skipped (not failed) when there is no database, e.g. in CI.
describe.skipIf(!process.env.DATABASE_URL)(
  "validateGraph against the seeded graph (Postgres)",
  () => {
    const MAIN = "urn:weave:graph:main";

    afterAll(async () => {
      await getPool().end();
    });

    it("validates the real Bellbird graph with the real seeded shapes", async () => {
      const store = new Store();
      await bootstrap(getPool(), store);
      const report = await validateGraph(getPool(), store, MAIN);

      expect(report.stats.shapes).toBe(5);
      expect(report.conforms).toBe(false);

      // The oracle. `weave:Task` has 4 members and inverse `bellbird:assignment` covers
      // three of them, so exactly one task is unowned — and it is the one the authored
      // fixture (the seed `governance.json`) also names.
      const owner = report.results.filter((r) => r.sourceShape === "ProcessOwnerShape");
      expect(owner.map((r) => r.focusNode)).toEqual([
        "https://ont.bellbird.coffee/task/accrue-loyalty-points",
      ]);
      expect(owner[0].resultSeverity).toBe("Warning");

      // The other four shapes cite predicates that do not occur in the graph at all
      // (dataClassification, riskClassification, allergenMatrix, masking), so every
      // target of those shapes fails. See the report notes: the fixture's 5/1 split was
      // authored, not computed.
      expect(report.stats.violations).toBeGreaterThan(report.stats.warnings);
      for (const s of report.shapes) expect(s.targets).toBeGreaterThan(0);
    });
  },
);
