// @vitest-environment node
import { describe, expect, it } from "vitest";

import { jsonOf, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type { ModelsConfig } from "@/lib/schemas/models";

import { GET } from "./route";

describe("GET /api/v1/models-config", () => {
  it("returns providers, tiers and budget; KPI totals derive from usage rows", async () => {
    const body = await jsonOf<ModelsConfig>(await GET(req("/api/v1/models-config")));
    expect(body.providers.some((p) => p.status === "invalid-key")).toBe(true);
    expect(body.tiers.high.options).toContain(body.tiers.high.selected);
    // the mock's Billing KPIs (1.24M tokens / 312 runs) must be sums of the rows
    const tokens = body.usage30d.engine.reduce((n, r) => n + r.tokens, 0);
    const runs = body.usage30d.engine.reduce((n, r) => n + r.runs, 0);
    expect(tokens).toBe(1_240_000);
    expect(runs).toBe(312);
    // budget burn (80%) derives from spend/cap
    expect((body.budget.spendUsd / body.budget.monthlyCapUsd) * 100).toBe(80);
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() => GET(req("/api/v1/models-config")));
    // THE FAULT, not merely "a header": the seeded sequence's first injection on this
    // path is a latency fault, which delays the REAL response and annotates it with the
    // exact delay. Asserting the value is what makes this fail if injection breaks.
    expect(res.headers.get("x-chaos")).toBe("latency;ms=3071");
    expect(res.status).toBe(200);
  });
});
