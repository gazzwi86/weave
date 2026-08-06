// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { SetKeyResponse } from "@/lib/schemas/ask";

const setProviderKey = vi.hoisted(() => vi.fn());
const getProviderBaseUrl = vi.hoisted(() => vi.fn());
const replaceProviderModels = vi.hoisted(() => vi.fn());
const probeProvider = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai/keys", () => ({
  setProviderKey,
  getProviderBaseUrl,
  replaceProviderModels,
}));
vi.mock("@/lib/ai/catalog", () => ({ probeProvider }));

import { POST } from "./route";

// Key management is Owner-only (settings:manage) — the fixture's default reader
// would 403, which forbidden.test.ts covers for every gated route.
const post = (body: unknown) =>
  POST(jsonReq("/api/v1/models-config/key", "POST", body, asRole("owner")));

describe("POST /api/v1/models-config/key", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getProviderBaseUrl.mockResolvedValue(null);
  });

  it("connects a key, stores the probed catalogue, and never echoes the key", async () => {
    setProviderKey.mockResolvedValueOnce(true);
    probeProvider.mockResolvedValueOnce({
      status: "connected",
      detail: "Anthropic accepted the key.",
      latencyMs: 42,
      models: ["claude-fable-5", "claude-haiku-4-5"],
      parameterSizesB: {},
    });
    const res = await post({ provider: "Anthropic", apiKey: "sk-ant-xyz12345" });
    expect(res.status).toBe(200);
    const body = await jsonOf<SetKeyResponse>(res);
    expect(body).toEqual({ provider: "Anthropic", status: "connected", modelCount: 2 });
    expect(JSON.stringify(body)).not.toContain("sk-ant");
    expect(setProviderKey).toHaveBeenCalledWith("Anthropic", "sk-ant-xyz12345", {
      baseUrl: undefined,
      latencyMs: 42,
    });
    expect(replaceProviderModels).toHaveBeenCalledWith(
      "Anthropic",
      ["claude-fable-5", "claude-haiku-4-5"],
      undefined,
      {},
    );
  });

  it("a failed probe still saves the key — Add saves untested — but no catalogue", async () => {
    setProviderKey.mockResolvedValueOnce(true);
    probeProvider.mockResolvedValueOnce({
      status: "unreachable",
      detail: "down",
      models: [],
      parameterSizesB: {},
    });
    const body = await jsonOf<SetKeyResponse>(
      await post({ provider: "Anthropic", apiKey: "sk-ant-xyz12345" }),
    );
    expect(body).toEqual({ provider: "Anthropic", status: "connected", modelCount: 0 });
    expect(replaceProviderModels).not.toHaveBeenCalled();
  });

  it("connects keyless when the provider routes via a base URL (Ollama)", async () => {
    getProviderBaseUrl.mockResolvedValue("http://host.docker.internal:11434/v1");
    setProviderKey.mockResolvedValueOnce(true);
    probeProvider.mockResolvedValueOnce({
      status: "connected",
      detail: "3 models",
      latencyMs: 9,
      models: ["llama3.3", "qwen3", "mistral"],
      parameterSizesB: { "llama3.3": 70, mistral: 7 },
    });
    const body = await jsonOf<SetKeyResponse>(await post({ provider: "Ollama (local)" }));
    expect(body).toEqual({
      provider: "Ollama (local)",
      status: "connected",
      modelCount: 3,
    });
    expect(probeProvider).toHaveBeenCalledWith("Ollama (local)", {
      apiKey: undefined,
      baseUrl: "http://host.docker.internal:11434/v1",
    });
    // The measured parameter sizes flow through to storage (0033) so the
    // Settings floor note can read them back — not just the model names.
    expect(replaceProviderModels).toHaveBeenCalledWith(
      "Ollama (local)",
      ["llama3.3", "qwen3", "mistral"],
      undefined,
      { "llama3.3": 70, mistral: 7 },
    );
  });

  it("refuses a keyless connect for a provider with no base URL", async () => {
    const body = await expectProblem(
      await post({ provider: "Google" }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("needs an API key");
    expect(setProviderKey).not.toHaveBeenCalled();
  });

  it("disconnects with apiKey null and no probe", async () => {
    setProviderKey.mockResolvedValueOnce(true);
    const body = await jsonOf<SetKeyResponse>(
      await post({ provider: "Anthropic", apiKey: null }),
    );
    expect(body).toEqual({ provider: "Anthropic", status: "available" });
    expect(probeProvider).not.toHaveBeenCalled();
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
