// @vitest-environment node
/**
 * DB-free unit tests for `governanceSlice`/`shaclCounts` — 0%/12% before this
 * file, nothing else exercises the real Postgres-backed implementation (the
 * route runs against the store-fixture). `governanceSlice` takes its
 * `ShaclValidator` as a parameter for exactly this reason — no `lib/shacl` mock
 * needed.
 */
import { describe, expect, it } from "vitest";

import type { Executor } from "../db/pool";
import type { Rule, StatementPatch } from "../schemas/governance";

import { governanceSlice, mergeStatementPatch, shaclCounts } from "./governance";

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

function fakeExecutor(rules: Omit<Rule, "targets" | "fails">[]): Executor {
  return {
    query: () =>
      Promise.resolve({
        rows: [{ slice: { documents: [], statements: [], rules } }],
      }),
  } as unknown as Executor;
}

describe("governanceSlice", () => {
  it("merges each rule's validation results (targets/fails) from the injected validator", async () => {
    const x = fakeExecutor([rule({ id: "shape-1" }), rule({ id: "shape-2" })]);
    const fail = {
      node: "n1",
      focus: "urn:n1",
      path: "https://example/p",
      value: "",
      message: "missing",
    };
    const slice = await governanceSlice(x, () =>
      Promise.resolve(new Map([["shape-1", { targets: 3, fails: [fail] }]])),
    );
    expect(slice.rules).toEqual([
      { ...rule({ id: "shape-1" }), targets: 3, fails: [fail] },
      { ...rule({ id: "shape-2" }), targets: 0, fails: [] },
    ]);
  });

  it("defaults an unvalidated rule to zero targets and no fails", async () => {
    const x = fakeExecutor([rule()]);
    const slice = await governanceSlice(x, () => Promise.resolve(new Map()));
    expect(slice.rules[0]).toMatchObject({ targets: 0, fails: [] });
  });

  it("counts stats over the SAME rules the response returns, so they cannot disagree", async () => {
    const x = fakeExecutor([rule({ id: "s1" })]);
    const slice = await governanceSlice(x, () =>
      Promise.resolve(
        new Map([
          [
            "s1",
            {
              targets: 1,
              fails: [{ node: "n", focus: "urn:n", path: "p", value: "", message: "m" }],
            },
          ],
        ]),
      ),
    );
    expect(slice.stats).toEqual({ shapes: 1, violations: 1, warnings: 0 });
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
