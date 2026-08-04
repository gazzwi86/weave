// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq, req } from "@/lib/api/test-utils";
import type { InsightRunEnqueued, InsightsResponse } from "@/lib/schemas/insights";

const startRun = vi.hoisted(() => vi.fn());
const latestRun = vi.hoisted(() => vi.fn());
vi.mock("@/lib/insights/store", () => ({ startRun, latestRun }));
const enqueue = vi.hoisted(() => vi.fn());
vi.mock("@/lib/jobs/boss", () => ({ enqueue }));

import { GET, POST } from "./route";

describe("POST /api/v1/insights", () => {
  it("starts a run and enqueues the job, gated on graph:stage", async () => {
    startRun.mockResolvedValueOnce("run-1");
    enqueue.mockResolvedValueOnce("job-1");
    const res = await POST(
      jsonReq("/api/v1/insights", "POST", {}, asRole("contributor")),
    );
    expect(res.status).toBe(202);
    expect((await jsonOf<InsightRunEnqueued>(res)).id).toBe("run-1");
    expect(enqueue).toHaveBeenCalledWith("insights.suggest", { runId: "run-1" });
  });

  it("403s a Reader", async () => {
    const body = await expectProblem(
      await POST(jsonReq("/api/v1/insights", "POST", {}, asRole("reader"))),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("graph:stage");
  });
});

describe("GET /api/v1/insights", () => {
  it("returns the cached latest run with its cards", async () => {
    const run: NonNullable<InsightsResponse["run"]> = {
      id: "run-1",
      requestedBy: "Jordan",
      startedAt: "2026-07-31T00:00:00Z",
      finishedAt: "2026-07-31T00:01:00Z",
      status: "done",
      failureReason: null,
      cards: [],
    };
    latestRun.mockResolvedValueOnce(run);
    expect(
      (await jsonOf<InsightsResponse>(await GET(req("/api/v1/insights")))).run,
    ).toEqual(run);
  });

  it("says null before the first run rather than inventing an empty one", async () => {
    latestRun.mockResolvedValueOnce(null);
    expect(
      (await jsonOf<InsightsResponse>(await GET(req("/api/v1/insights")))).run,
    ).toBeNull();
  });
});
