/**
 * `authErrorMessage` — the one pure helper in the browser auth client, 0% before
 * this file (nothing else in the unit suite reaches it: the sign-in/up templates
 * are UI-owned). `authClient` itself is not exercised here — it is a thin
 * `createAuthClient` call with no branch of its own to assert against.
 */
import { describe, expect, it } from "vitest";

import { authErrorMessage } from "./client";

describe("authErrorMessage", () => {
  it("prefers the server's own message", () => {
    expect(authErrorMessage({ message: "Invalid email or password" }, "fallback")).toBe(
      "Invalid email or password",
    );
  });

  it("falls back to statusText when there is no message", () => {
    expect(authErrorMessage({ statusText: "Bad Gateway" }, "fallback")).toBe(
      "Bad Gateway",
    );
  });

  it("falls back to the given fallback when there is neither", () => {
    expect(authErrorMessage({}, "Something went wrong")).toBe("Something went wrong");
  });

  it("falls back when there is no error object at all (a transport failure)", () => {
    expect(authErrorMessage(null, "Network error")).toBe("Network error");
  });
});
