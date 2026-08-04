// @vitest-environment node
import { describe, expect, it } from "vitest";

import { jsonOf, req } from "@/lib/api/test-utils";
import type { OperationPolicyRow } from "@/lib/schemas/operation-policy";

import { GET } from "./route";

describe("GET /api/v1/operation-policies", () => {
  it("lists operation policies for the seeded tasks", async () => {
    const res = await GET(req("/api/v1/operation-policies"));
    expect(res.status).toBe(200);
    const body = await jsonOf<OperationPolicyRow[]>(res);
    expect(body.length).toBeGreaterThanOrEqual(4);

    const drink = body.find((r) => r.iri.endsWith("/task/make-drink"));
    expect(drink).toEqual({
      iri: "https://ont.bellbird.coffee/task/make-drink",
      label: "Make drink",
      agentExecutable: true,
      humanOnly: false,
      reason: null,
      escalatesTo: null,
      escalatesToLabel: null,
      escalationWindow: null,
    });

    const reorder = body.find((r) => r.iri.endsWith("/task/raise-purchase-order"));
    expect(reorder).toEqual({
      iri: "https://ont.bellbird.coffee/task/raise-purchase-order",
      label: "Raise purchase order",
      agentExecutable: false,
      humanOnly: true,
      reason: "Commits company money to a supplier",
      escalatesTo: "https://ont.bellbird.coffee/actor/founder-gm",
      escalatesToLabel: "Founder & GM",
      escalationWindow: "PT4H",
    });

    // Unset stays unset — no invented default (plan §19.4).
    const food = body.find((r) => r.iri.endsWith("/task/prep-food"));
    expect(food?.agentExecutable).toBeNull();
    expect(food?.humanOnly).toBeNull();
  });
});
