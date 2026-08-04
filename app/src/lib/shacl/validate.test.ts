// @vitest-environment node
import { literal, namedNode, quad, Store } from "oxigraph";
import { afterAll, describe, expect, it } from "vitest";

import { getPool } from "../db/pool";
import { bootstrap } from "../sparql/projection";
import { ShaclError } from "./constraints";
import type { CompiledShape } from "./parse";
import {
  assertGraphIri,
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

/** Builds a `CompiledShape` directly — `shapes.ts`'s mini-language compiler is
 *  gone (task 7), and these tests exercise `validateShape`'s SPARQL, not the
 *  RDF round-trip (that is `render.test.ts`/`parse.test.ts`'s job). */
const cs = (over: Partial<CompiledShape>): CompiledShape => ({
  id: "S",
  targetKind: "dataset",
  path: { predicate: `${BB}dataClassification`, inverse: false },
  severity: "Violation",
  constraint: { component: "sh:MinCountConstraintComponent", minCount: 1 },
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
  const run = (over: Partial<CompiledShape>) => validateShape(fixture(), G, cs(over));

  it("fails min-count on the node missing the property, and only that one", () => {
    const { report, results } = run({});
    expect(report).toEqual({
      id: "S",
      severity: "Violation",
      targets: 2,
      applicable: true,
    });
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
      targetKind: "task",
      severity: "Warning",
      path: { predicate: `${BB}assignment`, inverse: true },
      message: "should have an owner",
    });
    expect(results.map((r) => [r.focusNode, r.resultSeverity, r.inversePath])).toEqual([
      [`${BB}task/bad`, "Warning", true],
    ]);
  });

  it("fails sh:hasValue on the node whose value differs", () => {
    const { results } = run({
      targetKind: "field",
      path: { predicate: `${BB}masking`, inverse: false },
      constraint: { component: "sh:HasValueConstraintComponent", hasValue: "tokenised" },
    });
    expect(results.map((r) => r.focusNode)).toEqual([`${BB}field/bad`]);
    expect(results[0].sourceConstraintComponent).toBe("sh:HasValueConstraintComponent");
  });

  it("reports no results when every target satisfies the shape", () => {
    const { results } = run({
      constraint: { component: "sh:MinCountConstraintComponent", minCount: 0 },
    });
    expect(results).toEqual([]);
  });

  // The bug `applicable` exists for (§8.4, formerly `assertPathOccurs`'s throw):
  // every seeded shape used to check a predicate the model had never contained,
  // so the governance layer ran green while checking nothing (docs/risks.md
  // item 9). A shape nobody's data can satisfy OR violate is not a control —
  // it reports `applicable: false` and no findings, rather than N false
  // violations or a thrown 500.
  it("marks a shape not applicable, with no findings, when its path occurs nowhere", () => {
    const { report, results } = run({
      path: { predicate: `${BB}riskClassification`, inverse: false },
      constraint: { component: "sh:HasValueConstraintComponent", hasValue: "high" },
    });
    expect(report.applicable).toBe(false);
    expect(results).toEqual([]);
  });

  it("counts an inverse path occurrence the same way — direction does not change applicability", () => {
    const { report } = run({
      targetKind: "task",
      path: { predicate: `${BB}assignment`, inverse: true },
    });
    expect(report.applicable).toBe(true);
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
      // fixture (the seed `governance.json`) also names. `sourceShape` is now the shape
      // IRI (render.ts's `shapeIri()`), not the bare seed id.
      const owner = report.results.filter(
        (r) => r.sourceShape === "https://ont.bellbird.coffee/ProcessOwnerShape",
      );
      expect(owner.map((r) => r.focusNode)).toEqual([
        "https://ont.bellbird.coffee/task/accrue-loyalty-points",
      ]);
      expect(owner[0].resultSeverity).toBe("Warning");

      // Every seeded shape's path is applicable (asserted somewhere in the graph) —
      // the golden fixture (__fixtures__/seeded-report.golden.json) is the record of
      // exactly which 6 violations and 1 warning that produces; three of the five
      // shapes report targets with zero findings (the data already satisfies them),
      // not because their path is unapplied.
      expect(report.shapes.every((s) => s.applicable === true)).toBe(true);
      expect(report.stats.violations).toBeGreaterThan(report.stats.warnings);
      for (const s of report.shapes) expect(s.targets).toBeGreaterThan(0);
    });
  },
);
