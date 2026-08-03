// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { ModelUnavailableError, NoModelKeyError } from "@/lib/ai/complete";
import { asRole, ctx, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";

vi.mock("@/lib/auth/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/access")>();
  return {
    ...actual,
    routePermission: (method: string, pathname: string) =>
      method === "POST" &&
      /^\/api\/v1\/interviews\/sessions\/[^/]+\/finish$/.test(pathname)
        ? "interview:run"
        : actual.routePermission(method, pathname),
  };
});

vi.mock("@/lib/db/pool", () => ({ getPool: () => ({}) }));

const finishSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/interviews/engine", () => ({ finishSession }));

import { POST } from "./route";

const AS_CONTRIBUTOR = asRole("contributor");
const post = (headers = AS_CONTRIBUTOR) =>
  POST(
    jsonReq("/api/v1/interviews/sessions/s1/finish", "POST", {}, headers),
    ctx({ id: "s1" }),
  );

describe("POST /api/v1/interviews/sessions/{id}/finish", () => {
  it("returns the narrative draft, 200", async () => {
    finishSession.mockResolvedValueOnce("# Menu pricing\n\nCost plus a margin.");
    const res = await post();
    expect(res.status).toBe(200);
    expect(await jsonOf(res)).toEqual({
      id: "s1",
      status: "complete",
      wikiDraft: "# Menu pricing\n\nCost plus a margin.",
    });
    expect(finishSession).toHaveBeenCalledWith({}, "s1");
  });

  it("404 problem+json for an unknown session", async () => {
    finishSession.mockResolvedValueOnce(null);
    const body = await expectProblem(
      await post(),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("s1");
  });

  it("a Reader may not finish an interview", async () => {
    const body = await expectProblem(
      await post(asRole("reader")),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("interview:run");
  });

  it("no model key → 400 connect-key problem, not a 500 (§7 degraded state)", async () => {
    finishSession.mockRejectedValueOnce(new NoModelKeyError());
    const body = await expectProblem(
      await post(),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("connect a key");
  });

  it("answers a wrong-tier/model config problem with a 4xx, not a 500", async () => {
    finishSession.mockRejectedValueOnce(
      new ModelUnavailableError("No connected provider offers 'claude-haiku-4-5'."),
    );
    const body = await expectProblem(
      await post(),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("No connected provider offers");
  });
});
