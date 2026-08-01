// @vitest-environment node
import { describe, expect, it } from "vitest";

import { jsonOf, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type { ModelsConfig } from "@/lib/schemas/models";

import { GET } from "./route";

describe("GET /api/v1/models-config", () => {
  it("returns providers, tiers, prices and a budget whose spend is derived", async () => {
    const body = await jsonOf<ModelsConfig>(await GET(req("/api/v1/models-config")));
    expect(body.providers.some((p) => p.status === "invalid-key")).toBe(true);
    expect(body.tiers.high.options).toContain(body.tiers.high.selected);
    // Every model a connected provider offers is priceable, and nothing ships
    // priced — Weave does not guess what a vendor charges.
    expect(body.prices.map((p) => p.model)).toEqual(body.tiers.high.options);
    expect(body.prices.every((p) => p.inputUsdPerMTok === null)).toBe(true);
    // Spend is a SUM over the call ledger, not a stored column: a deployment
    // that has called no model has spent nothing, and every rollup is empty.
    expect(body.budget.spendUsd).toBe(0);
    expect(body.usage30d).toEqual({ model: [], provider: [], tier: [] });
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
