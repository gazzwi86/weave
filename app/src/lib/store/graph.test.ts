// @vitest-environment node
import { describe, expect, it } from "vitest";

import { clauseSql } from "./graph";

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
});
