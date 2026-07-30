import { describe, expect, it } from "vitest";

import { classify } from "../scripts/prose-lint.mjs";

/*
 * The tier map is enforcement scope, so widening it is the quiet way to stop
 * linting the corpus. Each exemption below has to earn its line here, which is
 * what stops "exempt the file that failed" becoming the fix of first resort.
 */
describe("prose-lint tiers", () => {
  it("exempts eval case fixtures, which are captured data rather than prose", () => {
    expect(classify("app/prompts/evals/cases/insights.suggest/graph-orphan.md")).toBe(
      "exempt",
    );
  });

  it("still lints the rubrics beside them, which are authored prose", () => {
    expect(classify("app/prompts/evals/rubrics/insights.grounding.md")).not.toBe(
      "exempt",
    );
  });

  it("holds the standards and the spec to the strict tier", () => {
    expect(classify(".SPEC.md")).toBe("strict");
    expect(classify("docs/standards/prose-style.md")).toBe("strict");
  });

  it("lints ordinary docs at the relaxed tier", () => {
    expect(classify("docs/contributing/manual-testing-scenarios.md")).toBe("relaxed");
  });
});
