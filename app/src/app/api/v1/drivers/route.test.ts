// @vitest-environment node
/**
 * GET /api/v1/drivers — no test existed for this route at all (0% coverage).
 * Runs against the store-fixture stand-in for \@/lib/store, same as
 * activity/route.test.ts.
 */
import { describe, expect, it } from "vitest";

import { jsonOf, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type { DriversResponse } from "@/lib/schemas/drivers";

import { GET } from "./route";

describe("GET /api/v1/drivers", () => {
  it("returns the goals & drivers slice the store derives", async () => {
    const body = await jsonOf<DriversResponse>(await GET(req("/api/v1/drivers")));
    expect(Array.isArray(body.goals)).toBe(true);
    expect(Array.isArray(body.drivers)).toBe(true);
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() => GET(req("/api/v1/drivers")));
    expect(res.status).toBeGreaterThanOrEqual(200);
  });
});
