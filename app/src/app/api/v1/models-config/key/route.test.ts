// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { SetKeyResponse } from "@/lib/schemas/ask";

const setProviderKey = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai/keys", () => ({ setProviderKey }));

import { POST } from "./route";

// Key management is Owner-only (settings:manage) — the fixture's default reader
// would 403, which forbidden.test.ts covers for every gated route.
const post = (body: unknown) =>
  POST(jsonReq("/api/v1/models-config/key", "POST", body, asRole("owner")));

describe("POST /api/v1/models-config/key", () => {
  it("connects a key and reports the new status without echoing the key", async () => {
    setProviderKey.mockResolvedValueOnce(true);
    const res = await post({ provider: "Anthropic", apiKey: "sk-ant-xyz12345" });
    expect(res.status).toBe(200);
    const body = await jsonOf<SetKeyResponse>(res);
    expect(body).toEqual({ provider: "Anthropic", status: "connected" });
    expect(JSON.stringify(body)).not.toContain("sk-ant");
  });

  it("404s an unknown provider", async () => {
    setProviderKey.mockResolvedValueOnce(false);
    const body = await expectProblem(
      await post({ provider: "Nope", apiKey: null }),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("Nope");
  });

  it("rejects a too-short key", async () => {
    const body = await expectProblem(
      await post({ provider: "Anthropic", apiKey: "short" }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
  });
});
