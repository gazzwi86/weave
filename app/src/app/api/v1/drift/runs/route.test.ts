// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq, req } from "@/lib/api/test-utils";
import type { DriftRunEnqueued, DriftRunsResponse } from "@/lib/schemas/drift";

/*
 * ROUTE_PERMISSIONS (src/lib/auth/access.ts) is outside this surface's ownership
 * (.notes-drift.md documents the two rows a maintainer still needs to add), so
 * this test mocks `routePermission` to the post-integration answer rather than
 * asserting today's real 403 — that real 403 is covered separately by
 * `access.test.ts`'s route-mapping walker, which is expected to fail until the
 * rows land.
 */
vi.mock("@/lib/auth/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/access")>();
  return {
    ...actual,
    routePermission: (method: string, path: string) =>
      method === "POST" && path === "/api/v1/drift/runs"
        ? "governance:shape"
        : actual.routePermission(method, path),
  };
});

const startRun = vi.hoisted(() => vi.fn());
const listRuns = vi.hoisted(() => vi.fn());
vi.mock("@/lib/drift/store", () => ({ startRun, listRuns }));
const enqueue = vi.hoisted(() => vi.fn());
vi.mock("@/lib/jobs/boss", () => ({ enqueue }));

import { GET, POST } from "./route";

describe("POST /api/v1/drift/runs", () => {
  it("starts a run and enqueues the job, gated on governance:shape", async () => {
    startRun.mockResolvedValueOnce("run-1");
    enqueue.mockResolvedValueOnce("job-1");
    const res = await POST(jsonReq("/api/v1/drift/runs", "POST", {}, asRole("steward")));
    expect(res.status).toBe(202);
    const body = await jsonOf<DriftRunEnqueued>(res);
    expect(body.id).toBe("run-1");
    expect(enqueue).toHaveBeenCalledWith("drift.detect", { runId: "run-1" });
  });

  it("403s a Contributor", async () => {
    const body = await expectProblem(
      await POST(jsonReq("/api/v1/drift/runs", "POST", {}, asRole("contributor"))),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("governance:shape");
  });
});

describe("GET /api/v1/drift/runs", () => {
  it("returns recent runs with their findings", async () => {
    const runs: DriftRunsResponse["runs"] = [
      {
        id: "run-1",
        requestedBy: "Jordan",
        startedAt: "2026-07-30T00:00:00Z",
        finishedAt: "2026-07-30T00:01:00Z",
        status: "done",
        failureReason: null,
        findings: [],
      },
    ];
    listRuns.mockResolvedValueOnce(runs);
    const res = await GET(req("/api/v1/drift/runs"));
    const body = await jsonOf<DriftRunsResponse>(res);
    expect(body.runs).toEqual(runs);
  });
});
