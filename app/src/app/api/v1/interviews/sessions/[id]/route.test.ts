// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { ctx, expectProblem, jsonOf, req } from "@/lib/api/test-utils";
import type { SessionDetail } from "@/lib/schemas/interviews";

vi.mock("@/lib/db/pool", () => ({ getPool: () => ({}) }));

const sessionDetail = vi.hoisted(() => vi.fn());
vi.mock("@/lib/interviews/engine", () => ({ sessionDetail }));

import { GET } from "./route";

describe("GET /api/v1/interviews/sessions/{id}", () => {
  it("returns the transcript and claims so far", async () => {
    const detail: SessionDetail = {
      id: "s1",
      topic: "Menu pricing",
      technique: "laddering",
      experimental: false,
      status: "in_progress",
      transcript: [{ who: "ai", text: "What sets a price?" }],
      claims: [],
    };
    sessionDetail.mockResolvedValueOnce(detail);
    const body = await jsonOf<SessionDetail>(
      await GET(req("/api/v1/interviews/sessions/s1"), ctx({ id: "s1" })),
    );
    expect(body).toEqual(detail);
  });

  it("404 problem+json for an unknown session", async () => {
    sessionDetail.mockResolvedValueOnce(null);
    const body = await expectProblem(
      await GET(req("/api/v1/interviews/sessions/nope"), ctx({ id: "nope" })),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("nope");
  });
});
