// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";
import type { FilterClause } from "../api/filter";

import { clauseSql, entitiesPage, entityDetail, loadGraph } from "./graph";

function fakeExecutor(rows: unknown[]): Executor {
  return { query: vi.fn(() => Promise.resolve({ rows })) } as unknown as Executor;
}

/**
 * The filter translation is the one place a request influences statement TEXT, so it
 * is tested directly: the attribute may only ever pick a column from the frozen
 * allow-list, and every value leaves as a parameter.
 */
describe("clauseSql", () => {
  it("maps each operator onto a case-insensitive predicate, value parameterised", () => {
    const params: unknown[] = [];
    expect(clauseSql({ attr: "kind", op: "eq", value: "task" }, params)).toBe(
      "lower(kind) = lower($1)",
    );
    expect(clauseSql({ attr: "name", op: "co", value: "drink" }, params)).toBe(
      "lower(name) LIKE '%' || lower($2) || '%'",
    );
    expect(clauseSql({ attr: "name", op: "sw", value: "Order" }, params)).toBe(
      "lower(name) LIKE lower($3) || '%'",
    );
    expect(clauseSql({ attr: "kind", op: "ne", value: "task" }, params)).toBe(
      "lower(kind) IS DISTINCT FROM lower($4)",
    );
    expect(params).toEqual(["task", "drink", "Order", "task"]);
  });

  it("renders `pr` as a presence test and takes no parameter", () => {
    const params: unknown[] = [];
    expect(clauseSql({ attr: "description", op: "pr" }, params)).toBe(
      "(description IS NOT NULL AND description <> '')",
    );
    expect(params).toEqual([]);
  });

  it("quotes the one camelCase column so Postgres does not fold it", () => {
    expect(clauseSql({ attr: "updatedBy", op: "eq", value: "Matty" }, [])).toContain(
      'lower("updatedBy")',
    );
  });

  it("matches nothing for an attribute outside the allow-list — never all rows", () => {
    const params: unknown[] = [];
    expect(clauseSql({ attr: "secret", op: "eq", value: "x" }, params)).toBe("false");
    // The rejected value never reaches the statement, as a parameter or otherwise.
    expect(params).toEqual([]);
  });

  it("cannot smuggle SQL through the value — it leaves as a parameter", () => {
    const params: unknown[] = [];
    const sql = clauseSql(
      { attr: "name", op: "eq", value: "'; DROP TABLE quad --" },
      params,
    );
    expect(sql).toBe("lower(name) = lower($1)");
    expect(params).toEqual(["'; DROP TABLE quad --"]);
  });

  it("defaults a missing value to '' rather than dropping the parameter", () => {
    const params: unknown[] = [];
    clauseSql(
      { attr: "name", op: "eq", value: undefined } as unknown as FilterClause,
      params,
    );
    expect(params).toEqual([""]);
  });
});

describe("entitiesPage", () => {
  it("passes no extra filter params when there are no filter clauses", async () => {
    const x = fakeExecutor([{ node: { id: "n1" } }]);
    await entitiesPage([], { limit: 20, offset: 0 }, x);
    const [, params] = (x.query as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      unknown[],
    ];
    // Only MAIN_GRAPH plus queryPage's own limit/offset — no clause params appended.
    expect(params).toEqual(["urn:weave:graph:main", 20, 0]);
  });

  it("ANDs multiple clauses into one filter WHERE and unwraps the node rows", async () => {
    const x = fakeExecutor([{ node: { id: "n1" } }, { node: { id: "n2" } }]);
    const clauses: FilterClause[] = [
      { attr: "kind", op: "eq", value: "system" },
      { attr: "status", op: "pr" },
    ];
    const result = await entitiesPage(clauses, { limit: 20, offset: 0 }, x);
    const [sql, params] = (x.query as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      unknown[],
    ];
    expect(sql).toContain(
      "WHERE lower(kind) = lower($2) AND (status IS NOT NULL AND status <> '')",
    );
    expect(params).toEqual(["urn:weave:graph:main", "system", 20, 0]);
    expect(result.rows).toEqual([{ id: "n1" }, { id: "n2" }]);
  });
});

describe("entityDetail", () => {
  it("returns null when no entity carries that id", async () => {
    const x = fakeExecutor([]);
    await expect(entityDetail("gone", x)).resolves.toBeNull();
  });

  it("returns the detail when the entity exists", async () => {
    const detail = { entity: { id: "n1" }, relations: [], terms: [] };
    const x = fakeExecutor([{ detail }]);
    await expect(entityDetail("n1", x)).resolves.toEqual(detail);
  });
});

describe("loadGraph", () => {
  it("returns the queried graph row", async () => {
    // ponytail: empty maps — loadGraph reorders their keys from the schema enums,
    // and the real column always carries them (GRAPH_SQL builds all three).
    const graph = {
      currentVersion: "v1",
      strata: {},
      kinds: {},
      connectors: {},
      nodes: [],
      edges: [],
    };
    const x = fakeExecutor([{ graph }]);
    await expect(loadGraph(x)).resolves.toEqual(graph);
  });
});
