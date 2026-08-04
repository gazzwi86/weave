// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq, req } from "@/lib/api/test-utils";
import { MAIN_GRAPH } from "@/lib/store/triples";
import type { DerivationRunEnqueued, DerivationRunsResponse } from "@/lib/schemas/reason";

const startDerivationRun = vi.hoisted(() => vi.fn());
vi.mock("@/lib/reason/run", () => ({ startDerivationRun }));
const listRuns = vi.hoisted(() => vi.fn());
vi.mock("@/lib/reason/store", () => ({ listRuns }));

import { GET, POST } from "./route";

describe("POST /api/v1/derivations/runs", () => {
  it("starts a run against the main graph by default, gated on graph:stage", async () => {
    startDerivationRun.mockResolvedValueOnce("run-1");
    const res = await POST(
      jsonReq("/api/v1/derivations/runs", "POST", {}, asRole("contributor")),
    );
    expect(res.status).toBe(202);
    const body = await jsonOf<DerivationRunEnqueued>(res);
    expect(body.id).toBe("run-1");
    expect(startDerivationRun).toHaveBeenCalledWith(MAIN_GRAPH, "Gareth Williams");
  });

  it("starts a run against a named graph when given one", async () => {
    startDerivationRun.mockResolvedValueOnce("run-2");
    await POST(
      jsonReq(
        "/api/v1/derivations/runs",
        "POST",
        { graph: "urn:weave:branch:b1" },
        asRole("contributor"),
      ),
    );
    expect(startDerivationRun).toHaveBeenCalledWith(
      "urn:weave:branch:b1",
      "Gareth Williams",
    );
  });

  it("403s a Reader", async () => {
    const body = await expectProblem(
      await POST(jsonReq("/api/v1/derivations/runs", "POST", {}, asRole("reader"))),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("graph:stage");
  });
});

describe("GET /api/v1/derivations/runs", () => {
  it("returns recent runs, ungated", async () => {
    const runs: DerivationRunsResponse["runs"] = [
      {
        id: "run-1",
        graph: MAIN_GRAPH,
        status: "done",
        requestedBy: "Gareth Williams",
        startedAt: "2026-08-04T00:00:00Z",
        finishedAt: "2026-08-04T00:01:00Z",
        iterations: 3,
        derived: 7,
        detail: null,
      },
    ];
    listRuns.mockResolvedValueOnce(runs);
    const res = await GET(req("/api/v1/derivations/runs"));
    const body = await jsonOf<DerivationRunsResponse>(res);
    expect(body.runs).toEqual(runs);
  });
});
