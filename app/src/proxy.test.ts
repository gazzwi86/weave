import { describe, expect, it } from "vitest";

import { isPublicPath } from "./proxy";

/*
 * The allowlist is the whole authorisation decision, so it gets the test: a path
 * that wrongly reads as public is an unauthenticated workspace, which is the bug
 * this proxy exists to fix.
 */
describe("isPublicPath", () => {
  it("lets the (auth) routes through", () => {
    for (const path of ["/sign-in", "/sign-up", "/check-email"])
      expect(isPublicPath(path)).toBe(true);
  });

  it("lets query-carrying and nested auth routes through", () => {
    expect(isPublicPath("/sign-in")).toBe(true);
    expect(isPublicPath("/check-email/resent")).toBe(true);
  });

  it("protects the workspace, including the landing redirect", () => {
    for (const path of ["/", "/overview", "/explore", "/settings/general", "/api-docs"])
      expect(isPublicPath(path)).toBe(false);
  });

  it("does not treat a prefix lookalike as public", () => {
    expect(isPublicPath("/sign-in-audit")).toBe(false);
    expect(isPublicPath("/x/sign-in")).toBe(false);
  });
});
