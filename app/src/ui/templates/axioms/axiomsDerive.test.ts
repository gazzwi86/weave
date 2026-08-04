import { describe, expect, it } from "vitest";

import { AXIOM_TABS, tabFromParam } from "./axiomsDerive";

describe("tabFromParam", () => {
  it("falls back to the statements tab for an unknown parameter", () => {
    expect(tabFromParam("bogus")).toBe("statements");
    expect(tabFromParam(null)).toBe("statements");
  });

  it("keeps the five tabs in pipeline order", () => {
    expect(AXIOM_TABS.map((t) => t.id)).toEqual([
      "statements",
      "checks",
      "derivations",
      "vocabulary",
      "questions",
    ]);
  });
});
