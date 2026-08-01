// @vitest-environment node
import { describe, expect, it } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";

import { POST } from "./route";

// Same tier as POST .../key (settings:manage): Owner-only.
const post = (body: unknown) =>
  POST(jsonReq("/api/v1/models-config/tiers", "POST", body, asRole("owner")));

describe("POST /api/v1/models-config/tiers", () => {
  it("403s a non-Owner (settings:manage boundary)", async () => {
    const res = await POST(
      jsonReq("/api/v1/models-config/tiers", "POST", {
        high: "claude-fable-5",
        fast: "claude-haiku-4-5",
      }),
    );
    expect(res.status).toBe(403);
  });

  it("persists tier picks drawn from connected providers' catalogues", async () => {
    // The fixture offers the seeded connected provider's models (models.json).
    const res = await post({ high: "claude-opus-4-8", fast: "claude-haiku-4-5" });
    expect(res.status).toBe(200);
    const body = await jsonOf<{ high: string; fast: string }>(res);
    expect(body).toEqual({ high: "claude-opus-4-8", fast: "claude-haiku-4-5" });
  });

  it("refuses a model no connected provider offers — unknown models halt here", async () => {
    const body = await expectProblem(
      await post({ high: "gpt-5.2", fast: "claude-haiku-4-5" }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("gpt-5.2");
  });

  it("rejects an empty pick", async () => {
    const body = await expectProblem(
      await post({ high: "", fast: "claude-haiku-4-5" }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
  });
});
