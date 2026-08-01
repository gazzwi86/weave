// @vitest-environment node
import { describe, expect, it } from "vitest";

import { asRole, expectProblem, jsonReq } from "@/lib/api/test-utils";

import { POST } from "./route";

const post = (body: unknown) =>
  POST(jsonReq("/api/v1/models-config/prices", "POST", body, asRole("owner")));

const PRICED = {
  provider: "Anthropic",
  model: "claude-fable-5",
  inputUsdPerMTok: 3,
  outputUsdPerMTok: 15,
};

describe("POST /api/v1/models-config/prices", () => {
  it("403s a non-Owner (settings:manage boundary)", async () => {
    const res = await POST(
      jsonReq("/api/v1/models-config/prices", "POST", { prices: [PRICED] }),
    );
    expect(res.status).toBe(403);
  });

  it("persists a price", async () => {
    expect((await post({ prices: [PRICED] })).status).toBe(200);
  });

  it("accepts a null price — unpriced means free, not zero-and-tracked", async () => {
    const res = await post({
      prices: [{ ...PRICED, inputUsdPerMTok: null, outputUsdPerMTok: null }],
    });
    expect(res.status).toBe(200);
  });

  it("rejects a negative price", async () => {
    const body = await expectProblem(
      await post({ prices: [{ ...PRICED, inputUsdPerMTok: -1 }] }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
  });

  it("rejects a price sent as a string", async () => {
    const body = await expectProblem(
      await post({ prices: [{ ...PRICED, outputUsdPerMTok: "15" }] }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.[0].path).toContain("outputUsdPerMTok");
  });
});
