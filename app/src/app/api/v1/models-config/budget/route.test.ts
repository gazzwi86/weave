// @vitest-environment node
import { describe, expect, it } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { SetBudgetRequest } from "@/lib/schemas/models";

import { POST } from "./route";

// Same tier as POST .../key and .../tiers (settings:manage): Owner-only.
const post = (body: unknown) =>
  POST(jsonReq("/api/v1/models-config/budget", "POST", body, asRole("owner")));

const VALID = {
  enabled: true,
  monthlyCapUsd: 800,
  alertAtPct: 90,
  hardStop: true,
};

describe("POST /api/v1/models-config/budget", () => {
  it("403s a non-Owner (settings:manage boundary)", async () => {
    const res = await POST(jsonReq("/api/v1/models-config/budget", "POST", VALID));
    expect(res.status).toBe(403);
  });

  it("persists the policy", async () => {
    const res = await post(VALID);
    expect(res.status).toBe(200);
    expect(await jsonOf<SetBudgetRequest>(res)).toEqual(VALID);
  });

  it("turns budgeting off without demanding a cap — the all-local deployment", async () => {
    const res = await post({ ...VALID, enabled: false, monthlyCapUsd: null });
    expect(res.status).toBe(200);
  });

  it("refuses to enable budgeting with no cap", async () => {
    const body = await expectProblem(
      await post({ ...VALID, monthlyCapUsd: null }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.[0].path).toBe("monthlyCapUsd");
  });

  // The CHECKs on ai_budget (0003) answered at the trust boundary instead of as
  // a Postgres 23514 surfacing as a 500.
  it.each([
    ["a cap of zero", { monthlyCapUsd: 0 }],
    ["a negative cap", { monthlyCapUsd: -1 }],
    ["an alert above 100%", { alertAtPct: 101 }],
    ["an alert of zero", { alertAtPct: 0 }],
    ["a non-numeric cap", { monthlyCapUsd: "800" }],
  ])("rejects %s", async (_label, patch) => {
    const body = await expectProblem(
      await post({ ...VALID, ...patch }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
  });
});
