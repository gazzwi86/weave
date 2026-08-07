// @vitest-environment node
/**
 * DB-free unit tests for `governanceSlice`/`shaclCounts` — 0%/12% before this
 * file, nothing else exercises the real Postgres-backed implementation (the
 * route runs against the store-fixture). `governanceSlice` takes its
 * `ShaclValidator` as a parameter for exactly this reason — no `lib/shacl` mock
 * needed.
 */
import { afterAll, describe, expect, it } from "vitest";

import { getPool, type Executor } from "../db/pool";
import { renderShapeToQuads, shapeIri } from "../shacl";
import { ConstraintTypeSchema } from "../schemas/governance";
import type { ConstraintType, Rule, StatementPatch } from "../schemas/governance";

import {
  blastRadius,
  commitRule,
  constraintClause,
  governanceSlice,
  mergeStatementPatch,
  rankViolations,
  retireRule,
  shaclCounts,
  singlePointsOfFailure,
  toDbTerm,
} from "./governance";

const rule = (over: Partial<Rule> = {}): Omit<Rule, "targets" | "fails"> => ({
  id: "shape-1",
  targetKind: "component",
  targetLabel: "System",
  path: "https://example/p",
  severity: "violation",
  constraint: "sh:MinCountConstraintComponent",
  message: "m",
  source: "curated",
  ...over,
});

// `governanceSlice`'s own SQL query (`GOVERNANCE_SQL`) only carries
// documents/statements now (task 8 drops `shacl_shape`'s `rules` subquery);
// rules come from the third, injectable `loadRules` param instead — see
// governance.ts's doc comment on why that seam exists.
function fakeExecutor(): Executor {
  return {
    query: () =>
      Promise.resolve({
        rows: [{ slice: { documents: [], statements: [] } }],
      }),
  } as unknown as Executor;
}

const loadRules = (rules: Omit<Rule, "targets" | "fails">[]) => () =>
  Promise.resolve(rules);

describe("governanceSlice", () => {
  it("merges each rule's validation results (targets/fails) from the injected validator", async () => {
    const x = fakeExecutor();
    const fail = {
      node: "n1",
      focus: "urn:n1",
      path: "https://example/p",
      value: "",
      message: "missing",
    };
    // `governanceSlice` looks the validator's results up by shape IRI (`shapeIri()`,
    // render.ts) — the reader's `id` is still the bare seed id (task 8 drops
    // `shacl_shape`), so the fixture has to key on the IRI the same way the real
    // validator (lib/store/governance.ts's `shaclResults`) does.
    const slice = await governanceSlice(
      x,
      () =>
        Promise.resolve(
          new Map([
            [shapeIri("shape-1"), { targets: 3, fails: [fail], applicable: true }],
          ]),
        ),
      loadRules([rule({ id: "shape-1" }), rule({ id: "shape-2" })]),
    );
    expect(slice.rules).toEqual([
      { ...rule({ id: "shape-1" }), targets: 3, fails: [fail], applicable: true },
      { ...rule({ id: "shape-2" }), targets: 0, fails: [], applicable: null },
    ]);
  });

  it("defaults an unvalidated rule to zero targets and no fails", async () => {
    const x = fakeExecutor();
    const slice = await governanceSlice(
      x,
      () => Promise.resolve(new Map()),
      loadRules([rule()]),
    );
    expect(slice.rules[0]).toMatchObject({ targets: 0, fails: [] });
  });

  it("counts stats over the SAME rules the response returns, so they cannot disagree", async () => {
    const x = fakeExecutor();
    const slice = await governanceSlice(
      x,
      () =>
        Promise.resolve(
          new Map([
            [
              shapeIri("s1"),
              {
                targets: 1,
                fails: [
                  { node: "n", focus: "urn:n", path: "p", value: "", message: "m" },
                ],
                applicable: true,
              },
            ],
          ]),
        ),
      loadRules([rule({ id: "s1" })]),
    );
    expect(slice.stats).toEqual({ shapes: 1, violations: 1, warnings: 0 });
  });
});

describe("toDbTerm", () => {
  // Phase 1 wrote this and nothing covered it: the DB-backed tests that reach it
  // skip without DATABASE_URL, so it scored CRAP 42 at 0%. It is pure, so it does
  // not need a database to be tested.
  it("maps a named node to an iri term", () => {
    expect(toDbTerm({ termType: "NamedNode", value: "https://example.org/a" })).toEqual({
      kind: "iri",
      value: "https://example.org/a",
    });
  });

  it("drops the datatype when a literal is a plain string", () => {
    expect(
      toDbTerm({
        termType: "Literal",
        value: "hello",
        datatype: { value: "http://www.w3.org/2001/XMLSchema#string" },
      }),
    ).toEqual({ kind: "literal", value: "hello" });
  });

  it("keeps a non-string datatype", () => {
    expect(
      toDbTerm({
        termType: "Literal",
        value: "1",
        datatype: { value: "http://www.w3.org/2001/XMLSchema#integer" },
      }),
    ).toEqual({
      kind: "literal",
      value: "1",
      datatype: "http://www.w3.org/2001/XMLSchema#integer",
    });
  });

  it("keeps a language tag", () => {
    expect(toDbTerm({ termType: "Literal", value: "bonjour", language: "fr" })).toEqual({
      kind: "literal",
      value: "bonjour",
      lang: "fr",
    });
  });

  it("refuses a blank node, which would mean skolemisation missed one", () => {
    expect(() => toDbTerm({ termType: "BlankNode", value: "b0" })).toThrow(/skolem bug/);
  });
});

describe("shaclCounts", () => {
  const fails = (n: number): Rule["fails"] =>
    Array.from({ length: n }, () => ({
      node: "n",
      focus: "urn:n",
      path: "p",
      value: "",
      message: "m",
    }));

  it("sums fails per severity, ignoring rules of the other severity", () => {
    const rules: Rule[] = [
      { ...rule({ severity: "violation" }), targets: 0, fails: fails(2) },
      { ...rule({ severity: "warning" }), targets: 0, fails: fails(1) },
      { ...rule({ severity: "violation" }), targets: 0, fails: fails(0) },
    ];
    expect(shaclCounts(rules)).toEqual({ violations: 2, warnings: 1 });
  });

  it("is all zero with no rules", () => {
    expect(shaclCounts([])).toEqual({ violations: 0, warnings: 0 });
  });
});

describe("constraintClause", () => {
  // Every type but "required" used to throw — T12 (council remediation): the
  // engine (shacl/constraints.ts) renders every type the drawer offers, so all
  // six must produce a clause that actually renders, not a `ShaclError`.
  const RENDERABLE: readonly ConstraintType[] = [
    "required",
    "minmax",
    "datatype",
    "pattern",
    "enum",
    "range",
  ];

  it.each(RENDERABLE)("%s renders to real SHACL, not a throw", (constraintType) => {
    const clause = constraintClause("classification", constraintType);
    expect(() =>
      renderShapeToQuads({
        id: "TestShape",
        targetKind: "component",
        targetLabel: "Component",
        path: "classification",
        severity: "violation",
        constraint: clause,
        message: "m",
        source: null,
        note: null,
      }),
    ).not.toThrow();
  });

  // The drawer may not name a constraint the engine refuses. `sh:sparql` had no
  // compiled component in `shacl/constraints.ts` and never will without a real
  // SHACL engine, so offering it was a promise nothing kept: every author who
  // picked it got a `ShaclError` at save. The type is gone from the enum rather
  // than left throwing, which makes `constraintClause`'s switch exhaustive over
  // exactly what runs.
  it("offers only constraints the engine runs, so every type renders", () => {
    expect(ConstraintTypeSchema.options).toEqual(RENDERABLE);
    expect(ConstraintTypeSchema.safeParse("sparql").success).toBe(false);
  });
});

describe("blastRadius", () => {
  it("counts each source's distinct served targets, over the serving connector", () => {
    const edges = [
      { source: "svc-a", target: "dom-1" },
      { source: "svc-a", target: "dom-2" },
      { source: "svc-b", target: "dom-2" },
    ];
    expect(blastRadius(edges)).toEqual(
      new Map([
        ["svc-a", 2],
        ["svc-b", 1],
      ]),
    );
  });

  it("counts a target served twice by the same source once", () => {
    const edges = [
      { source: "svc-a", target: "dom-1" },
      { source: "svc-a", target: "dom-1" },
    ];
    expect(blastRadius(edges)).toEqual(new Map([["svc-a", 1]]));
  });

  it("is empty with no edges", () => {
    expect(blastRadius([])).toEqual(new Map());
  });
});

describe("singlePointsOfFailure", () => {
  it("names the sole source serving a target, grouped by that source", () => {
    const edges = [
      { source: "svc-a", target: "dom-1" },
      { source: "svc-a", target: "dom-2" },
      { source: "svc-b", target: "dom-3" },
      { source: "svc-c", target: "dom-3" },
    ];
    // dom-1 and dom-2 have exactly one source (svc-a); dom-3 has two (svc-b, svc-c),
    // so neither svc-b nor svc-c is a single point of failure for it.
    expect(singlePointsOfFailure(edges)).toEqual([
      { node: "svc-a", targets: ["dom-1", "dom-2"] },
    ]);
  });

  it("finds nothing when every target has an alternate source", () => {
    const edges = [
      { source: "svc-a", target: "dom-1" },
      { source: "svc-b", target: "dom-1" },
    ];
    expect(singlePointsOfFailure(edges)).toEqual([]);
  });
});

describe("rankViolations", () => {
  const fail = (over: Partial<Rule["fails"][number]> = {}): Rule["fails"][number] => ({
    node: "n",
    focus: "urn:n",
    path: "p",
    value: "",
    message: "m",
    ...over,
  });

  it("sorts violations by blast radius, highest cost first", () => {
    const rules: Rule[] = [
      {
        ...rule({ id: "LowCost", severity: "violation" }),
        targets: 0,
        fails: [fail({ node: "low", message: "low cost" })],
      },
      {
        ...rule({ id: "HighCost", severity: "violation" }),
        targets: 0,
        fails: [fail({ node: "high", message: "high cost" })],
      },
    ];
    const radius = new Map([
      ["low", 1],
      ["high", 9],
    ]);
    expect(rankViolations(rules, radius)).toEqual([
      {
        ruleId: "HighCost",
        severity: "violation",
        node: "high",
        message: "high cost",
        blastRadius: 9,
      },
      {
        ruleId: "LowCost",
        severity: "violation",
        node: "low",
        message: "low cost",
        blastRadius: 1,
      },
    ]);
  });

  it("treats a node absent from the blast-radius map as 0, not a crash", () => {
    const rules: Rule[] = [
      {
        ...rule({ id: "Untracked", severity: "warning" }),
        targets: 0,
        fails: [fail({ node: "unknown" })],
      },
    ];
    expect(rankViolations(rules, new Map())[0].blastRadius).toBe(0);
  });

  it("flattens every rule's fails, not just the first", () => {
    const rules: Rule[] = [
      {
        ...rule({ id: "R", severity: "violation" }),
        targets: 0,
        fails: [fail({ node: "a" }), fail({ node: "b" })],
      },
    ];
    expect(rankViolations(rules, new Map())).toHaveLength(2);
  });
});

describe("mergeStatementPatch", () => {
  const row = {
    document: "Doc",
    section: "§1",
    quote: "Q",
    rfc: "MUST",
    modelledAs: null,
    shape: "SomeShape",
  };

  it("keeps every current field when the patch is empty", () => {
    expect(mergeStatementPatch(row, {})).toEqual({
      document: "Doc",
      section: "§1",
      quote: "Q",
      rfc: "MUST",
      modelledAs: undefined,
    });
  });

  it("overrides only the fields the patch sets", () => {
    const patch: StatementPatch = { quote: "New quote", rfc: "SHOULD" };
    expect(mergeStatementPatch(row, patch)).toMatchObject({
      document: "Doc",
      quote: "New quote",
      rfc: "SHOULD",
    });
  });

  it("prefers the patch's modelledAs over the row's existing value", () => {
    const withModel = { ...row, modelledAs: "urn:old" };
    expect(mergeStatementPatch(withModel, { modelledAs: "urn:new" }).modelledAs).toBe(
      "urn:new",
    );
  });
});

// The real Postgres-backed path — no injected loadRules/validate, so this is
// the only place `shapeRows`, `commitRule`'s persistence (not just its gate
// check), and `retireRule`'s axiom+quad deletion actually run against a
// database, same reason golden.test.ts is `skipIf(!process.env.DATABASE_URL)`.
describe.skipIf(!process.env.DATABASE_URL)("commitRule / retireRule (Postgres)", () => {
  afterAll(async () => {
    await getPool().end();
  });

  it("commits a hand-authored shape, surfaces it via the real governanceSlice, then retires it", async () => {
    const id = "GovernanceRoundTripTestShape";
    const committed = await commitRule({
      id,
      targetKindId: "component",
      targetLabel: "Component",
      path: "bellbird:testRoundTripPath",
      constraintType: "required",
      severity: "Violation",
      message: "round-trip test rule",
    });
    expect(committed.id).toBe(id);
    expect(committed.constraint).toContain("sh:minCount 1");

    try {
      const slice = await governanceSlice(getPool());
      const found = slice.rules.find((r) => r.id === id);
      expect(found).toBeDefined();
      expect(found?.constraint).toContain("sh:minCount 1");
    } finally {
      expect(await retireRule(id)).toBe(true);
    }

    const after = await governanceSlice(getPool());
    expect(after.rules.map((r) => r.id)).not.toContain(id);
  });
});
