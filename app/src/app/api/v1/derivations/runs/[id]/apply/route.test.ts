// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { asRole, ctx, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { ApplyRunResponse } from "@/lib/schemas/reason";

const applyRun = vi.hoisted(() => vi.fn());
vi.mock("@/lib/reason/apply", () => ({ applyRun }));

import { POST } from "./route";

describe("POST /api/v1/derivations/runs/{id}/apply", () => {
  it("stages the surviving batch and returns the proposal id", async () => {
    applyRun.mockResolvedValueOnce({
      proposalId: "prop-1",
      applied: 43,
      excluded: 2,
    });
    const res = await POST(
      jsonReq(
        "/api/v1/derivations/runs/run-1/apply",
        "POST",
        { exclude: [3, 7] },
        asRole("steward"),
      ),
      ctx({ id: "run-1" }),
    );
    expect(res.status).toBe(201);
    const body = await jsonOf<ApplyRunResponse>(res);
    expect(body).toEqual({ proposalId: "prop-1", applied: 43, excluded: 2 });
    expect(applyRun).toHaveBeenCalledWith("run-1", expect.any(String), [3, 7]);
  });

  it("applies with no exclusions when the body omits `exclude`", async () => {
    applyRun.mockResolvedValueOnce({ proposalId: "prop-2", applied: 5, excluded: 0 });
    const res = await POST(
      jsonReq("/api/v1/derivations/runs/run-1/apply", "POST", {}, asRole("steward")),
      ctx({ id: "run-1" }),
    );
    expect(res.status).toBe(201);
    expect(applyRun).toHaveBeenCalledWith("run-1", expect.any(String), undefined);
  });

  it("404s an unknown run", async () => {
    applyRun.mockResolvedValueOnce(null);
    const body = await expectProblem(
      await POST(
        jsonReq("/api/v1/derivations/runs/nope/apply", "POST", {}, asRole("steward")),
        ctx({ id: "nope" }),
      ),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("nope");
  });

  it("403s a contributor — apply is governance:shape", async () => {
    const res = await POST(
      jsonReq("/api/v1/derivations/runs/run-1/apply", "POST", {}, asRole("contributor")),
      ctx({ id: "run-1" }),
    );
    expect(res.status).toBe(403);
  });
});
