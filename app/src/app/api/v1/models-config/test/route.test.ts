// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { TestKeyResponse } from "@/lib/schemas/ask";

const probeProvider = vi.hoisted(() => vi.fn());
const getProviderBaseUrl = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai/catalog", () => ({ probeProvider }));
vi.mock("@/lib/ai/keys", () => ({ getProviderBaseUrl }));

import { POST } from "./route";

// Same tier as POST .../key (settings:manage): Owner-only.
const post = (body: unknown) =>
  POST(jsonReq("/api/v1/models-config/test", "POST", body, asRole("owner")));

describe("POST /api/v1/models-config/test", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getProviderBaseUrl.mockResolvedValue(null);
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
    expect(probeProvider).not.toHaveBeenCalled();
  });

  it("probes the provider for real and never echoes the key", async () => {
    probeProvider.mockResolvedValueOnce({
      status: "connected",
      detail: "Anthropic accepted the key.",
      latencyMs: 12,
      models: ["claude-fable-5"],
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
    expect(probeProvider).toHaveBeenCalledWith("Anthropic", {
      apiKey: "sk-ant-xyz12345",
      baseUrl: undefined,
    });
  });

  it("probes keyless against the stored base URL (Ollama)", async () => {
    getProviderBaseUrl.mockResolvedValue("http://host.docker.internal:11434/v1");
    probeProvider.mockResolvedValueOnce({
      status: "connected",
      detail: "Ollama (local) answered with 4 models.",
      latencyMs: 3,
      models: ["llama3.3"],
    });
    const body = await jsonOf<TestKeyResponse>(
      await post({ provider: "Ollama (local)" }),
    );
    expect(body.status).toBe("connected");
    expect(probeProvider).toHaveBeenCalledWith("Ollama (local)", {
      apiKey: undefined,
      baseUrl: "http://host.docker.internal:11434/v1",
    });
  });

  it("reports a rejected key without a fake success", async () => {
    probeProvider.mockResolvedValueOnce({
      status: "rejected",
      detail: "Anthropic rejected the key (401) — paste a current one.",
      models: [],
    });
    const body = await jsonOf<TestKeyResponse>(
      await post({ provider: "Anthropic", apiKey: "sk-ant-stale123" }),
    );
    expect(body.status).toBe("rejected");
  });

  it("passes through the probe's honest not-wired answer", async () => {
    probeProvider.mockResolvedValueOnce({
      status: "not-wired",
      detail:
        "Weave cannot test Google live yet — Add provider still saves the key untested.",
      models: [],
    });
    const body = await jsonOf<TestKeyResponse>(
      await post({ provider: "Google", apiKey: "google-key-123" }),
    );
    expect(body.status).toBe("not-wired");
  });

  it("rejects a too-short key before probing anything", async () => {
    const body = await expectProblem(
      await post({ provider: "Anthropic", apiKey: "short" }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
    expect(probeProvider).not.toHaveBeenCalled();
  });
});
