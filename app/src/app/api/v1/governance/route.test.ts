// @vitest-environment node
import { describe, expect, it } from "vitest";

import { jsonOf, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type { GovernanceResponse } from "@/lib/schemas/governance";

import { GET } from "./route";

describe("GET /api/v1/governance", () => {
  it("returns documents, statements, rules + derived SHACL stats", async () => {
    const body = await jsonOf<GovernanceResponse>(await GET(req("/api/v1/governance")));
    expect(body.documents).toHaveLength(5);
    expect(body.statements.length).toBeGreaterThanOrEqual(12);
    // canonical numbers: derived from fails, matching the mock's shared constants
    expect(body.stats).toEqual({ shapes: 5, violations: 6, warnings: 1 });
    // every enforcing shape referenced by a statement exists in rules
    const ruleIds = new Set(body.rules.map((r) => r.id));
    const enforced = body.statements.filter((s) => s.shape !== null);
    expect(enforced.every((s) => s.shape !== null && ruleIds.has(s.shape))).toBe(true);
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() => GET(req("/api/v1/governance")));
    expect(res.headers.get("x-chaos")).toBeTruthy();
  });
});
