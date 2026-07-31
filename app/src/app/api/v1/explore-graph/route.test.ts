// @vitest-environment node
import { describe, expect, it } from "vitest";

import { jsonOf, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type { ExploreGraphResponse } from "@/lib/schemas/graph";

import { GET } from "./route";

describe("GET /api/v1/explore-graph", () => {
  it("returns the full graph with derived KPI stats", async () => {
    const res = await GET(req("/api/v1/explore-graph"));
    expect(res.status).toBe(200);
    const body = await jsonOf<ExploreGraphResponse>(res);
    // canonical Bellbird numbers — all derived, single source of truth
    expect(body.stats).toEqual({
      entities: 45,
      relations: 65,
      violations: 6,
      warnings: 1,
    });
    expect(body.nodes).toHaveLength(body.stats.entities);
    expect(body.edges).toHaveLength(body.stats.relations);
    expect(body.currentVersion).toBe("v14");
    expect(Object.keys(body.kinds)).toHaveLength(18);
    expect(Object.keys(body.connectors)).toHaveLength(8);
  });

  it("carries a seeded goal node — goals are a graph kind, not a bespoke page", async () => {
    const res = await GET(req("/api/v1/explore-graph"));
    const body = await jsonOf<ExploreGraphResponse>(res);
    const goal = body.nodes.find((n) => n.id === "goal-loyalty-5k");
    expect(goal?.kind).toBe("goal");
    expect(goal?.name).toBe("5,000 loyalty members by Q4");
    expect(body.kinds.goal).toMatchObject({ label: "Goal", stratum: "generics" });
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() => GET(req("/api/v1/explore-graph")));
    // THE FAULT, not merely "a header": the seeded sequence's first injection on this
    // path is a latency fault, which delays the REAL response and annotates it with the
    // exact delay. Asserting the value is what makes this fail if injection breaks.
    expect(res.headers.get("x-chaos")).toBe("latency;ms=1340");
    expect(res.status).toBe(200);
  });
});
