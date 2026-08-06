// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  FLOOR_PARAMS_B,
  isBelowFloor,
  parseParameterSizeB,
  probeProvider,
} from "./catalog";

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
    fetchMock.mockResolvedValueOnce(new Response("not found", { status: 404 }));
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

  it("reads real parameter sizes off Ollama's native /api/tags after connecting", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [{ id: "qwen2.5-coder:14b" }] })),
    );
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          models: [
            {
              name: "qwen2.5-coder:14b",
              details: { parameter_size: "14.8B" },
            },
          ],
        }),
      ),
    );
    const out = await probeProvider("Ollama (local)", {
      baseUrl: "http://host.docker.internal:11434/v1",
    });
    expect(out.parameterSizesB).toEqual({ "qwen2.5-coder:14b": 14.8 });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "http://host.docker.internal:11434/api/tags",
    );
  });

  it("stays silent on parameter sizes when /api/tags 404s (a non-Ollama gateway)", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [{ id: "gpt-oss" }] })),
    );
    fetchMock.mockResolvedValueOnce(new Response("not found", { status: 404 }));
    const out = await probeProvider("LiteLLM gateway", {
      baseUrl: "https://litellm.bellbird.internal/v1",
    });
    expect(out.parameterSizesB).toEqual({});
  });

  it("stays silent on parameter sizes when /api/tags is unreachable", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [{ id: "llama3.3" }] })),
    );
    fetchMock.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const out = await probeProvider("Ollama (local)", {
      baseUrl: "http://host.docker.internal:11434/v1",
    });
    expect(out.status).toBe("connected");
    expect(out.parameterSizesB).toEqual({});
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

describe("parseParameterSizeB", () => {
  it("parses whole and fractional billions", () => {
    expect(parseParameterSizeB("14.8B")).toBeCloseTo(14.8);
    expect(parseParameterSizeB("70B")).toBeCloseTo(70);
  });

  it("parses millions down into fractional billions", () => {
    expect(parseParameterSizeB("670M")).toBeCloseTo(0.67);
  });

  it("is case-insensitive on the unit", () => {
    expect(parseParameterSizeB("9.4b")).toBeCloseTo(9.4);
  });

  it("returns undefined for anything it doesn't recognise, never a guess", () => {
    expect(parseParameterSizeB("8x22B")).toBeUndefined();
    expect(parseParameterSizeB("")).toBeUndefined();
    expect(parseParameterSizeB("huge")).toBeUndefined();
  });
});

describe("isBelowFloor", () => {
  it("flags every model the evidence actually saw fail (9-15B)", () => {
    expect(isBelowFloor(9.4)).toBe(true);
    expect(isBelowFloor(14.8)).toBe(true);
  });

  it("does not flag a model at or above the recommended floor", () => {
    expect(isBelowFloor(35)).toBe(false);
    expect(isBelowFloor(FLOOR_PARAMS_B)).toBe(false);
  });

  it("leaves margin below the recommended ~35B so a borderline capable model (32B) isn't wrongly flagged", () => {
    expect(isBelowFloor(32)).toBe(false);
  });
});
