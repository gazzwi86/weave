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
      relations: 69,
      violations: 7,
      warnings: 1,
    });
    expect(body.nodes).toHaveLength(body.stats.entities);
    expect(body.edges).toHaveLength(body.stats.relations);
    expect(body.currentVersion).toBe("v14");
    expect(Object.keys(body.kinds)).toHaveLength(21);
    expect(Object.keys(body.connectors)).toHaveLength(8);
    // Object key order IS display order: strata always read Generics → Triggers →
    // Technology → Data, and kinds follow the rationalised meta-model order —
    // jsonb_object_agg would otherwise emit length-then-bytewise key order.
    expect(Object.keys(body.strata)).toEqual([
      "generics",
      "triggers",
      "technology",
      "data",
    ]);
    expect(Object.keys(body.kinds).slice(0, 8)).toEqual([
      "goal",
      "driver",
      "constraint",
      "domain",
      "capability",
      "team",
      "actor",
      "product",
    ]);
  });

  it("carries the reasoner's derived edges as a separate array from asserted edges", async () => {
    // Phase 4 task 6 (axioms-and-reasoner.md §19.7): `derivedEdges` is the
    // dashed x-ray, never merged into `edges` — §7.5's invariant that
    // `urn:weave:graph:derived` stays invisible to normal graph reads.
    const res = await GET(req("/api/v1/explore-graph"));
    const body = await jsonOf<ExploreGraphResponse>(res);
    expect(Array.isArray(body.derivedEdges)).toBe(true);
  });

  it("carries seeded entity tags — the legend's tag rows filter on them", async () => {
    const res = await GET(req("/api/v1/explore-graph"));
    const body = await jsonOf<ExploreGraphResponse>(res);
    const pci = body.nodes.find((n) => n.id === "con-pci");
    expect(pci?.tags).toEqual(["compliance"]);
    const untagged = body.nodes.find((n) => n.id === "dom-admin");
    expect(untagged?.tags).toBeUndefined();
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
