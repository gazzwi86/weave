// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { FilterError } from "./filter";
import { apiError, requireSession, sessionPrincipal } from "./handler";
import { anonReq, asRole, expectProblem, req } from "./test-utils";

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock("@/lib/auth");
  vi.resetModules();
});

describe("apiError", () => {
  it("never puts the raw error message in the problem detail", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const secret = 'duplicate key value violates unique constraint "members_pkey"';
    const body = await expectProblem(
      apiError(new Error(secret), "/api/v1/members"),
      500,
      "https://weave.dev/problems/internal",
    );
    expect(body.detail).not.toContain(secret);
    expect(body.detail).toBeTruthy();
    // …but the operator still gets it, tied to the request path.
    expect(logged).toHaveBeenCalledWith(
      "[api] unhandled error",
      "/api/v1/members",
      expect.objectContaining({ message: secret }),
    );
  });

  it("still maps known lib errors onto their own problem type", async () => {
    const body = await expectProblem(
      apiError(new FilterError("bad filter"), "/api/v1/entities"),
      400,
      "https://weave.dev/problems/invalid-filter",
    );
    expect(body.detail).toBe("bad filter");
  });
});

describe("requireSession", () => {
  it("passes a request with a session and refuses one without", async () => {
    expect(await requireSession(req("/api/v1/members"))).toBeNull();
    const denied = await requireSession(anonReq("/api/v1/members"));
    expect(denied).not.toBeNull();
    expect(denied?.status).toBe(401);
  });

  it("answers a session lookup failure with a problem document, not a crash", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.doMock("@/lib/auth", () => ({
      getAuth: () => ({
        api: {
          getSession: () => Promise.reject(new Error("connection refused")),
        },
      }),
    }));
    const { requireSession: fresh } = await import("./handler");
    const body = await expectProblem(
      (await fresh(req("/api/v1/members"))) ?? new Response(),
      500,
      "https://weave.dev/problems/internal",
    );
    expect(body.detail).not.toContain("connection refused");
  });
});

describe("sessionPrincipal", () => {
  it("binds a browser session to a tool principal carrying its live role", async () => {
    const principal = await sessionPrincipal(
      req("/api/v1/ask", { headers: asRole("contributor") }),
    );
    expect(principal).toEqual({
      userId: "gareth",
      role: "contributor",
      // Not a minted agent token: this is a human in a browser, and the read
      // tools a model may call cost no permission and write no provenance.
      tokenId: "session",
      label: "web session",
    });
  });

  it("is null with no session at all, so every tool call is refused by name", async () => {
    expect(await sessionPrincipal(anonReq("/api/v1/ask"))).toBeNull();
  });
});
