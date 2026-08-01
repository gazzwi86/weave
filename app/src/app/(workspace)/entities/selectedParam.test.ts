import { describe, expect, it } from "vitest";

import { initialSelectedId } from "./selectedParam";

/**
 * `?selected=<node>` is how the Rules page's "Open instance" button arms the
 * inspector (GovernanceTemplate's onOpenInstance → `/entities?selected=<node>`) —
 * pure so the param-parsing is testable without mounting the query-driven container.
 */
describe("initialSelectedId", () => {
  it("reads the selected param", () => {
    expect(initialSelectedId(new URLSearchParams("selected=cmp-deputy"))).toBe(
      "cmp-deputy",
    );
  });

  it("is null when the param is absent", () => {
    expect(initialSelectedId(new URLSearchParams())).toBeNull();
  });

  it("is null when the param is present but empty", () => {
    expect(initialSelectedId(new URLSearchParams("selected="))).toBeNull();
  });
});
