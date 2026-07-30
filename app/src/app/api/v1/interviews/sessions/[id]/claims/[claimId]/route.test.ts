// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { asRole, ctx, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";

vi.mock("@/lib/auth/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/access")>();
  return {
    ...actual,
    routePermission: (method: string, pathname: string) =>
      method === "POST" &&
      /^\/api\/v1\/interviews\/sessions\/[^/]+\/claims\/[^/]+$/.test(pathname)
        ? "interview:run"
        : actual.routePermission(method, pathname),
  };
});

vi.mock("@/lib/db/pool", () => ({ getPool: () => ({}) }));

const actOnClaim = vi.hoisted(() => vi.fn());
vi.mock("@/lib/interviews/engine", () => ({ actOnClaim }));

import { POST } from "./route";

const AS_CONTRIBUTOR = asRole("contributor");
const post = (body: unknown, headers = AS_CONTRIBUTOR) =>
  POST(
    jsonReq("/api/v1/interviews/sessions/s1/claims/c1", "POST", body, headers),
    ctx({ id: "s1", claimId: "c1" }),
  );

describe("POST /api/v1/interviews/sessions/{id}/claims/{claimId}", () => {
  it("confirms a claim, staged onto the session's proposal", async () => {
    actOnClaim.mockResolvedValueOnce({
      id: "c1",
      status: "confirmed",
      sentence: "X owns Y.",
    });
    const res = await post({ action: "confirm" });
    expect(res.status).toBe(200);
    expect(await jsonOf(res)).toEqual({
      id: "c1",
      status: "confirmed",
      sentence: "X owns Y.",
    });
    expect(actOnClaim).toHaveBeenCalledWith({}, "s1", "c1", { action: "confirm" });
  });

  it("rejects a claim with a note", async () => {
    actOnClaim.mockResolvedValueOnce({
      id: "c1",
      status: "rejected",
      sentence: "X owns Y.",
      note: "Not what I said.",
    });
    const body = await jsonOf(await post({ action: "reject", note: "Not what I said." }));
    expect(body).toMatchObject({ status: "rejected", note: "Not what I said." });
  });

  it("404 problem+json when the claim is not pending (or does not exist)", async () => {
    actOnClaim.mockResolvedValueOnce(null);
    const body = await expectProblem(
      await post({ action: "confirm" }),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("c1");
  });

  it("400 problem+json for an invalid action", async () => {
    const body = await expectProblem(
      await post({ action: "maybe" }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.some((e) => e.path.includes("action"))).toBe(true);
  });

  it("a Reader may not act on a claim", async () => {
    const body = await expectProblem(
      await post({ action: "confirm" }, asRole("reader")),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("interview:run");
  });
});
