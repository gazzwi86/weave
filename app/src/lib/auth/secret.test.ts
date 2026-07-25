// @vitest-environment node
import { describe, expect, it } from "vitest";

import { assertAuthSecret, PLACEHOLDER_AUTH_SECRET } from "./secret";

describe("assertAuthSecret", () => {
  it("refuses to boot on the published placeholder in production", () => {
    expect(() =>
      assertAuthSecret({
        NODE_ENV: "production",
        BETTER_AUTH_SECRET: PLACEHOLDER_AUTH_SECRET,
      }),
    ).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("allows the placeholder outside production — local dev must keep working", () => {
    expect(() =>
      assertAuthSecret({
        NODE_ENV: "development",
        BETTER_AUTH_SECRET: PLACEHOLDER_AUTH_SECRET,
      }),
    ).not.toThrow();
  });

  it("allows a real secret in production", () => {
    expect(() =>
      assertAuthSecret({ NODE_ENV: "production", BETTER_AUTH_SECRET: "s3cret" }),
    ).not.toThrow();
  });
});
