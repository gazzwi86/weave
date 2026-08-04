// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { asRole, ctx, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { ExcludeFactsResponse } from "@/lib/schemas/reason";
import { MAIN_GRAPH } from "@/lib/store/triples";

const excludeFacts = vi.hoisted(() => vi.fn());
const getRunWithFacts = vi.hoisted(() => vi.fn());
vi.mock("@/lib/reason/store", () => ({ excludeFacts, getRunWithFacts }));

import { POST } from "./route";

const run = {
  id: "run-1",
  graph: MAIN_GRAPH,
  status: "done" as const,
  requestedBy: "Gareth Williams",
  startedAt: "2026-08-04T00:00:00Z",
  finishedAt: "2026-08-04T00:01:00Z",
  iterations: 1,
  derived: 2,
  detail: null,
  facts: [],
};

describe("POST /api/v1/derivations/runs/{id}/exclusions", () => {
  it("excludes the named seqs and returns the count", async () => {
    getRunWithFacts.mockResolvedValueOnce(run);
    excludeFacts.mockResolvedValueOnce(2);
    const res = await POST(
      jsonReq(
        "/api/v1/derivations/runs/run-1/exclusions",
        "POST",
        { seqs: [0, 1], reason: "not applicable here" },
        asRole("steward"),
      ),
      ctx({ id: "run-1" }),
    );
    expect(res.status).toBe(200);
    const body = await jsonOf<ExcludeFactsResponse>(res);
    expect(body).toEqual({ excluded: 2 });
    expect(excludeFacts).toHaveBeenCalledWith(
      "run-1",
      [0, 1],
      expect.any(String),
      "not applicable here",
    );
  });

  it("404s an unknown run", async () => {
    getRunWithFacts.mockResolvedValueOnce(null);
    const body = await expectProblem(
      await POST(
        jsonReq(
          "/api/v1/derivations/runs/nope/exclusions",
          "POST",
          { seqs: [0] },
          asRole("steward"),
        ),
        ctx({ id: "nope" }),
      ),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("nope");
  });

  it("400s an empty seqs list", async () => {
    getRunWithFacts.mockResolvedValueOnce(run);
    const body = await expectProblem(
      await POST(
        jsonReq(
          "/api/v1/derivations/runs/run-1/exclusions",
          "POST",
          { seqs: [] },
          asRole("steward"),
        ),
        ctx({ id: "run-1" }),
      ),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.[0]?.path).toContain("seqs");
  });

  it("403s a contributor — exclusions are governance:shape, not graph:stage", async () => {
    const res = await POST(
      jsonReq(
        "/api/v1/derivations/runs/run-1/exclusions",
        "POST",
        { seqs: [0] },
        asRole("contributor"),
      ),
      ctx({ id: "run-1" }),
    );
    expect(res.status).toBe(403);
  });
});
