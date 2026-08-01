// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { probeProvider } from "./catalog";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

describe("probeProvider", () => {
  afterEach(() => {
    fetchMock.mockReset();
  });

  it("lists an OpenAI-compatible endpoint's models keyless (Ollama)", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [{ id: "llama3.3" }, { id: "qwen3" }] })),
    );
    const out = await probeProvider("Ollama (local)", {
      baseUrl: "http://host.docker.internal:11434/v1",
    });
    expect(out.status).toBe("connected");
    expect(out.models).toEqual(["llama3.3", "qwen3"]);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://host.docker.internal:11434/v1/models",
      { headers: {} },
    );
  });

  it("sends the key as a bearer and reports 401 as rejected", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 401 }));
    const out = await probeProvider("OpenAI", { apiKey: "sk-openai-stale1" });
    expect(out.status).toBe("rejected");
    expect(out.models).toEqual([]);
    expect(fetchMock).toHaveBeenCalledWith("https://api.openai.com/v1/models", {
      headers: { authorization: "Bearer sk-openai-stale1" },
    });
  });

  it("reports a network failure as unreachable, never a throw", async () => {
    fetchMock.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const out = await probeProvider("LiteLLM gateway", {
      baseUrl: "https://litellm.bellbird.internal/v1",
    });
    expect(out.status).toBe("unreachable");
    expect(out.detail).toContain("ECONNREFUSED");
  });

  it("is honest about a provider with neither a probe nor a base URL", async () => {
    const out = await probeProvider("Google", { apiKey: "google-key-123" });
    expect(out.status).toBe("not-wired");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses to probe Anthropic or OpenAI without a key", async () => {
    expect((await probeProvider("Anthropic", {})).status).toBe("rejected");
    expect((await probeProvider("OpenAI", {})).status).toBe("rejected");
  });
});
