// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { TestKeyResponse } from "@/lib/schemas/ask";

const probeKey = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai/anthropic", () => ({ probeKey }));

import { POST } from "./route";

// Same tier as POST .../key (settings:manage): Owner-only.
const post = (body: unknown) =>
  POST(jsonReq("/api/v1/models-config/test", "POST", body, asRole("owner")));

describe("POST /api/v1/models-config/test", () => {
  beforeEach(() => {
    probeKey.mockClear();
  });

  it("403s a non-Owner before touching the provider (settings:manage boundary)", async () => {
    // Default fixture role is "reader", the least privileged — access.ts's
    // ROUTE_PERMISSIONS entry for this path is what turns this into a 403.
    const res = await POST(
      jsonReq("/api/v1/models-config/test", "POST", {
        provider: "Anthropic",
        apiKey: "sk-ant-xyz12345",
      }),
    );
    expect(res.status).toBe(403);
    expect(probeKey).not.toHaveBeenCalled();
  });

  it("probes Anthropic for real and never echoes the key", async () => {
    probeKey.mockResolvedValueOnce({
      status: "connected",
      detail: "Anthropic accepted the key.",
    });
    const res = await post({ provider: "Anthropic", apiKey: "sk-ant-xyz12345" });
    expect(res.status).toBe(200);
    const body = await jsonOf<TestKeyResponse>(res);
    expect(body).toEqual({
      provider: "Anthropic",
      status: "connected",
      detail: "Anthropic accepted the key.",
    });
    expect(JSON.stringify(body)).not.toContain("sk-ant");
    expect(probeKey).toHaveBeenCalledWith("sk-ant-xyz12345");
  });

  it("reports a rejected key without a fake success", async () => {
    probeKey.mockResolvedValueOnce({
      status: "rejected",
      detail: "Anthropic rejected the key (401) — paste a current one.",
    });
    const body = await jsonOf<TestKeyResponse>(
      await post({ provider: "Anthropic", apiKey: "sk-ant-stale123" }),
    );
    expect(body.status).toBe("rejected");
  });

  it("is honest about a provider with no wired probe, rather than faking one", async () => {
    const body = await jsonOf<TestKeyResponse>(
      await post({ provider: "OpenAI", apiKey: "sk-openai-xx" }),
    );
    expect(body).toEqual({
      provider: "OpenAI",
      status: "not-wired",
      detail:
        "Weave cannot test OpenAI live yet — Add provider still saves the key untested.",
    });
    expect(probeKey).not.toHaveBeenCalled();
  });

  it("rejects a too-short key before probing anything", async () => {
    const body = await expectProblem(
      await post({ provider: "Anthropic", apiKey: "short" }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
    expect(probeKey).not.toHaveBeenCalled();
  });
});
