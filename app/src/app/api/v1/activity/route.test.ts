// @vitest-environment node
import { describe, expect, it } from "vitest";

import { expectProblem, jsonOf, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type { ActivityResponse } from "@/lib/schemas/activity";

import { GET } from "./route";

describe("GET /api/v1/activity", () => {
  it("returns the PROV ledger with agents, paginated", async () => {
    const res = await GET(req("/api/v1/activity?perPage=5"));
    const body = await jsonOf<ActivityResponse>(res);
    expect(body.items).toHaveLength(5);
    expect(res.headers.get("x-total-count")).toBe("18");
    expect(res.headers.get("link")).toContain('rel="next"');
    expect(body.agents["Claude Desktop · MCP client"].mcp).toBe(true);
  });

  it("filters by agent and type", async () => {
    const res = await GET(req("/api/v1/activity?agent=Weave agent&type=reasoning"));
    const body = await jsonOf<ActivityResponse>(res);
    expect(body.items.length).toBeGreaterThan(0);
    expect(
      body.items.every((e) => e.agent === "Weave agent" && e.type === "reasoning"),
    ).toBe(true);
  });

  it("400 problem+json on bad pagination", async () => {
    const res = await GET(req("/api/v1/activity?page=0"));
    const problemBody = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/invalid-pagination",
    );
    expect(problemBody.status).toBe(400);
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() => GET(req("/api/v1/activity")));
    expect(res.headers.get("x-chaos")).toBeTruthy();
  });
});
