// @vitest-environment node
import { describe, expect, it } from "vitest";

import { applyFilter, FilterError, parseFilter } from "./filter";

const items = [
  { id: "a", kind: "task", name: "Make drink", status: "published" },
  { id: "b", kind: "task", name: "Prep food", status: "draft" },
  { id: "c", kind: "event", name: "Order placed", status: "published", note: "" },
];

describe("parseFilter (RFC 7644 subset)", () => {
  it("parses eq/co/pr clauses joined with and", () => {
    expect(parseFilter('kind eq "task" and name co "drink"')).toEqual([
      { attr: "kind", op: "eq", value: "task" },
      { attr: "name", op: "co", value: "drink" },
    ]);
    expect(parseFilter("note pr")).toEqual([{ attr: "note", op: "pr" }]);
  });

  it("throws FilterError on junk", () => {
    expect(() => parseFilter('kind gt "task"')).toThrow(FilterError);
    expect(() => parseFilter("kind eq task")).toThrow(FilterError);
  });
});

describe("applyFilter", () => {
  it("ANDs clauses, case-insensitively", () => {
    expect(
      applyFilter(items, parseFilter('kind eq "TASK" and status eq "draft"')),
    ).toEqual([items[1]]);
    expect(applyFilter(items, parseFilter('name sw "order"'))).toEqual([items[2]]);
    expect(applyFilter(items, parseFilter('kind ne "task"'))).toEqual([items[2]]);
  });

  it("pr means present and non-empty", () => {
    expect(applyFilter(items, parseFilter("note pr"))).toEqual([]);
    expect(applyFilter(items, parseFilter("name pr"))).toHaveLength(3);
  });
});
