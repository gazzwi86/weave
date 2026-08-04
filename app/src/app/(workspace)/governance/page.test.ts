import { describe, expect, it } from "vitest";

import { redirectTargetForGovernance } from "./page";

describe("redirectTargetForGovernance", () => {
  it("redirects the rules tab to /rules?tab=checks", () => {
    expect(redirectTargetForGovernance(new URLSearchParams("tab=rules"))).toBe(
      "/rules?tab=checks",
    );
  });

  it("redirects the statements tab to /rules?tab=statements", () => {
    expect(redirectTargetForGovernance(new URLSearchParams("tab=statements"))).toBe(
      "/rules?tab=statements",
    );
  });

  it("redirects a bare /governance to Import's documents tab", () => {
    expect(redirectTargetForGovernance(new URLSearchParams(""))).toBe("/import?tab=docs");
  });

  it("redirects ?tab=docs to Import's documents tab", () => {
    expect(redirectTargetForGovernance(new URLSearchParams("tab=docs"))).toBe(
      "/import?tab=docs",
    );
  });

  it("carries a rule deep link through as axiom", () => {
    expect(
      redirectTargetForGovernance(new URLSearchParams("tab=rules&rule=CardDataShape")),
    ).toBe("/rules?tab=checks&axiom=CardDataShape");
  });
});
