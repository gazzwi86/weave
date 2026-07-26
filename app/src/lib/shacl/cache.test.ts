// @vitest-environment node
import { literal, namedNode, quad, Store } from "oxigraph";
import type { QueryResult, QueryResultRow } from "pg";
import { beforeEach, describe, expect, it } from "vitest";

import type { Executor } from "../db/pool";
import { getReport, invalidate, isFresh, stamp, TTL_MS } from "./cache";
import type { ShapeRow } from "./shapes";
import type { ValidationReport } from "./validate";

const BB = "https://ont.bellbird.coffee/";
const WV = "https://weave.io/ontology/";
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";

const SHAPE: ShapeRow = {
  id: "DatasetClassificationShape",
  target_kind: "dataset",
  severity: "violation",
  constraint_: "sh:path bellbird:dataClassification · sh:minCount 1",
  message: "must be classified",
};

// The shapes come from Postgres, but nothing in the cache's behaviour depends on
// Postgres — a stub Executor keeps these tests running in CI without a database.
const stubExecutor: Executor = {
  query: <R extends QueryResultRow = QueryResultRow>(): Promise<QueryResult<R>> =>
    Promise.resolve({
      rows: [SHAPE] as unknown as R[],
      rowCount: 1,
      command: "SELECT",
      oid: 0,
      fields: [],
    }),
};

function graphWith(store: Store, graph: string, datasets: readonly string[]): Store {
  const add = (s: string, p: string, o: string | { lit: string }): void => {
    store.add(
      quad(
        namedNode(s),
        namedNode(p),
        typeof o === "string" ? namedNode(o) : literal(o.lit),
        namedNode(graph),
      ),
    );
  };
  add(`${WV}Dataset`, `${WV}kindId`, { lit: "dataset" });
  // The shape's path has to occur somewhere in the graph or `assertPathOccurs`
  // throws — a shape nobody's data can satisfy or violate is not a control. It is
  // asserted on a subject that is NOT a Dataset on purpose: the vocabulary exists,
  // no focus node uses it, so every dataset below still fails and the failure means
  // something about the datasets rather than about the shape.
  add(`${BB}glossary/classification`, `${BB}dataClassification`, { lit: "restricted" });
  for (const id of datasets) add(`${BB}dataset/${id}`, RDF_TYPE, `${WV}Dataset`);
  return store;
}

const failing = (entry: { report: ValidationReport }): string[] =>
  entry.report.results.map((r) => r.focusNode);

describe("stamp / isFresh", () => {
  it("expires exactly one TTL after the computation", () => {
    const now = Date.parse("2026-07-25T09:00:00.000Z");
    const entry = stamp({} as ValidationReport, now);
    expect(entry.computedAt).toBe("2026-07-25T09:00:00.000Z");
    expect(entry.expiresAt).toBe("2026-07-25T10:00:00.000Z");
    expect(isFresh(entry, now + TTL_MS - 1)).toBe(true);
    expect(isFresh(entry, now + TTL_MS)).toBe(false);
  });
});

describe("getReport", () => {
  const A = "urn:weave:test:cache:a";
  const B = "urn:weave:test:cache:b";
  const now = Date.parse("2026-07-25T09:00:00.000Z");

  beforeEach(() => {
    invalidate();
  });

  it("returns the same report twice without recomputing", async () => {
    const store = graphWith(new Store(), A, ["one"]);
    const first = await getReport(stubExecutor, store, A, now);
    expect(failing(first)).toEqual([`${BB}dataset/one`]);

    // A recompute would see this and report two failures. A cache hit cannot.
    graphWith(store, A, ["two"]);
    const second = await getReport(stubExecutor, store, A, now + 1000);
    expect(second).toBe(first);
    expect(second.computedAt).toBe(first.computedAt);
  });

  it("keys on the named graph — a branch validates separately from main", async () => {
    const store = graphWith(graphWith(new Store(), A, ["one"]), B, ["one", "two"]);
    const a = await getReport(stubExecutor, store, A, now);
    const b = await getReport(stubExecutor, store, B, now);
    expect(a).not.toBe(b);
    expect(failing(a)).toHaveLength(1);
    expect(failing(b)).toHaveLength(2);
    expect(a.report.graph).toBe(A);
    expect(b.report.graph).toBe(B);
  });

  it("recomputes once the entry has expired", async () => {
    const store = graphWith(new Store(), A, ["one"]);
    const first = await getReport(stubExecutor, store, A, now);
    graphWith(store, A, ["two"]);

    expect(await getReport(stubExecutor, store, A, now + TTL_MS - 1)).toBe(first);
    const fresh = await getReport(stubExecutor, store, A, now + TTL_MS);
    expect(fresh).not.toBe(first);
    expect(failing(fresh)).toEqual([`${BB}dataset/one`, `${BB}dataset/two`]);
    expect(fresh.computedAt).toBe("2026-07-25T10:00:00.000Z");
  });

  it("re-checks on demand after invalidate, and only for the graph named", async () => {
    const store = graphWith(graphWith(new Store(), A, ["one"]), B, ["one"]);
    const a = await getReport(stubExecutor, store, A, now);
    const b = await getReport(stubExecutor, store, B, now);

    graphWith(store, A, ["two"]);
    invalidate(A);
    expect(failing(await getReport(stubExecutor, store, A, now))).toHaveLength(2);
    expect(await getReport(stubExecutor, store, B, now)).toBe(b);
    expect(a.report.stats.violations).toBe(1);
  });

  it("rejects a graph IRI that is not one, before it reaches the cache key", async () => {
    await expect(getReport(stubExecutor, new Store(), "not an iri", now)).rejects.toThrow(
      /graph IRI/,
    );
  });

  it("throws rather than reporting an empty graph as conforming", async () => {
    await expect(
      getReport(stubExecutor, new Store(), "urn:weave:test:cache:empty", now),
    ).rejects.toThrow(/empty/);
  });
});
