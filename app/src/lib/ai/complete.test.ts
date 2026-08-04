// @vitest-environment node
/**
 * Routing, not model behaviour: these pin WHICH provider a tier reaches and how
 * loudly it fails when none can serve it. No live endpoint is touched — the
 * OpenAI-compatible path is asserted through a stubbed `fetch`, the Anthropic
 * path through a mocked SDK.
 */
import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

import {
  BudgetExceededError,
  complete,
  EmptyModelOutputError,
  isAiConfigError,
  ModelUnavailableError,
  NoModelKeyError,
  type OnChunk,
  streamComplete,
  type StreamChunk,
  unfence,
  unfenceJson,
} from "./complete";
import { encryptKey } from "./keys";

const create = vi.hoisted(() => vi.fn());
const stream = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create, stream };
  },
}));

interface Row {
  model: string | null;
  provider: string | null;
  base_url: string | null;
  api_key_enc: string | null;
  connected: number;
}

const route = (row: Partial<Row>): Executor =>
  ({
    query: () =>
      Promise.resolve({
        rows: [
          {
            model: "qwen2.5-coder:14b",
            provider: "Ollama",
            base_url: "http://host.docker.internal:11434/v1",
            api_key_enc: null,
            connected: 1,
            ...row,
          },
        ],
      }),
  }) as unknown as Executor;

/** The routing row, plus a budget row for the statement that asks for one. */
const budgeted = (state: Record<string, unknown>): Executor =>
  ({
    query: (sql: string) =>
      Promise.resolve({
        rows: sql.includes("FROM ai_budget b")
          ? [
              {
                enabled: true,
                hard_stop: true,
                alert_at_pct: "80",
                cap: 500,
                spend: 600,
                over_cap: false,
                over_alert: true,
                ...state,
              },
            ]
          : [
              {
                model: "qwen2.5-coder:14b",
                provider: "Ollama",
                base_url: "http://host.docker.internal:11434/v1",
                api_key_enc: null,
                connected: 1,
              },
            ],
      }),
  }) as unknown as Executor;

const okReply = (body: unknown) =>
  vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve(body),
  });

const CHAT = {
  choices: [{ message: { content: "hello from ollama" } }],
  usage: { prompt_tokens: 11, completion_tokens: 7 },
};

describe("complete", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("routes a tier to the keyless base-URL provider that offers its model", async () => {
    const fetchMock = okReply(CHAT);
    vi.stubGlobal("fetch", fetchMock);

    const out = await complete("fast", "say hi", route({}));

    expect(out.text).toBe("hello from ollama");
    expect(out.model).toBe("qwen2.5-coder:14b");
    expect(out.provider).toBe("Ollama");
    expect(out.inputTokens).toBe(11);
    expect(out.outputTokens).toBe(7);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://host.docker.internal:11434/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBeUndefined();
    expect(JSON.parse(init.body as string)).toMatchObject({
      model: "qwen2.5-coder:14b",
      messages: [{ role: "user", content: "say hi" }],
    });
  });

  it("sends a bearer token when the provider stored a key", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "test-secret");
    const fetchMock = okReply(CHAT);
    vi.stubGlobal("fetch", fetchMock);

    await complete(
      "high",
      "p",
      route({ provider: "OpenAI", api_key_enc: encryptKey("sk-open") }),
    );

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer sk-open");
  });

  it("calls Anthropic through its SDK and keeps its token counts", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-env");
    create.mockResolvedValue({
      content: [{ type: "text", text: "hi" }],
      usage: { input_tokens: 3, output_tokens: 4 },
    });

    const out = await complete(
      "high",
      "p",
      route({ provider: "Anthropic", model: "claude-opus-5", base_url: null }),
    );

    expect(out).toEqual({
      text: "hi",
      model: "claude-opus-5",
      provider: "Anthropic",
      inputTokens: 3,
      outputTokens: 4,
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ model: "claude-opus-5" }),
    );
  });

  it("throws NoModelKeyError when no provider is connected at all", async () => {
    await expect(complete("fast", "p", route({ connected: 0 }))).rejects.toThrow(
      NoModelKeyError,
    );
  });

  it("throws NoModelKeyError when the routed Anthropic row holds no key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    await expect(
      complete("high", "p", route({ provider: "Anthropic", base_url: null })),
    ).rejects.toThrow(NoModelKeyError);
  });

  it("refuses to substitute when nothing connected offers the tier's model", async () => {
    await expect(
      complete("fast", "p", route({ provider: null, base_url: null })),
    ).rejects.toThrow(/No connected provider offers 'qwen2\.5-coder:14b'/);
  });

  it("refuses when the tier has no model selected", async () => {
    await expect(
      complete("fast", "p", route({ model: null, provider: null })),
    ).rejects.toThrow(/No model is selected for the 'fast' tier/);
  });

  it("refuses a prompt whose tier is 'none'", async () => {
    await expect(complete("none", "p", route({}))).rejects.toThrow(ModelUnavailableError);
  });

  it("reports the provider's own error rather than a bare failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        text: () => Promise.resolve("model not found"),
      }),
    );
    await expect(complete("fast", "p", route({}))).rejects.toThrow(
      /Ollama answered 404 .*model not found/,
    );
  });

  it("refuses an OpenAI-compatible answer that carries no message", async () => {
    vi.stubGlobal("fetch", okReply({ choices: [] }));
    await expect(complete("fast", "p", route({}))).rejects.toThrow(
      /answered without a message/,
    );
  });

  it("records the call it just made against the ledger", async () => {
    const fetchMock = okReply(CHAT);
    vi.stubGlobal("fetch", fetchMock);
    const base = route({});
    const query = vi.fn((sql: string, params?: unknown[]) => base.query(sql, params));
    await complete("fast", "say hi", { query } as unknown as Executor);

    const insert = query.mock.calls.find(([sql]) => sql.includes("INSERT INTO ai_call"));
    expect(insert?.[1]).toEqual(["Ollama", "qwen2.5-coder:14b", "fast", 11, 7]);
  });

  it("refuses before spending anything when a capped budget is exhausted", async () => {
    const fetchMock = okReply(CHAT);
    vi.stubGlobal("fetch", fetchMock);

    await expect(complete("fast", "p", budgeted({ over_cap: true }))).rejects.toThrow(
      BudgetExceededError,
    );
    // The point of checking BEFORE the call: no request was ever made.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not refuse while budgeting is disabled — the all-local deployment", async () => {
    vi.stubGlobal("fetch", okReply(CHAT));
    const out = await complete(
      "fast",
      "p",
      budgeted({ enabled: false, over_cap: true, cap: null }),
    );
    expect(out.text).toBe("hello from ollama");
  });

  it("puts every config-recoverable failure in the same 4xx family", () => {
    // Every catch site that turns NoModelKeyError into a 400 must turn all of
    // these into one too — otherwise a spent budget, a wrong-tier route, a
    // timeout, or an empty reply reads to the user as a crash.
    expect(isAiConfigError(new BudgetExceededError("spent"))).toBe(true);
    expect(isAiConfigError(new NoModelKeyError())).toBe(true);
    expect(isAiConfigError(new ModelUnavailableError("no"))).toBe(true);
    expect(isAiConfigError(new EmptyModelOutputError())).toBe(true);
    expect(isAiConfigError(new Error("some other bug"))).toBe(false);
  });

  it("sends 8000 max_tokens — 2000 starves reasoning models mid-thought", async () => {
    // Captured, qwen3.5:9b on insights.suggest: finish_reason "length" at 2000
    // completion_tokens with 8345 chars of reasoning and zero content.
    const fetchMock = okReply(CHAT);
    vi.stubGlobal("fetch", fetchMock);
    await complete("fast", "say hi", route({}));
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({ max_tokens: 8000 });
  });

  it("raises ModelUnavailableError, not a hang, when the endpoint never answers", async () => {
    vi.stubEnv("AI_TIMEOUT_MS", "10");
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("aborted"), { name: "TimeoutError" })),
    );
    await expect(complete("fast", "p", route({}))).rejects.toThrow(ModelUnavailableError);
    await expect(complete("fast", "p", route({}))).rejects.toThrow(
      /qwen2\.5-coder:14b.*within 10ms.*OLLAMA_CONTEXT_LENGTH/s,
    );
  });
});

/**
 * The fixture is a real capture from Ollama 0.x `/v1` on deepseek-r1:14b
 * (`__fixtures__/ollama-r1-stream.txt`), trimmed to its shape-carrying lines:
 * thinking in `delta.reasoning` with `delta.content` empty, then the answer in
 * `delta.content`, then a `choices: []` chunk carrying usage, then `[DONE]`.
 * Nothing here touches a live endpoint.
 */
const FIXTURE = readFileSync(
  new URL("./__fixtures__/ollama-r1-stream.txt", import.meta.url),
  "utf8",
);

/** A fetch stub whose body streams `text` in the byte slices `splits` describes —
 * the point being that SSE frames do not arrive on chunk boundaries. */
const streamingReply = (text: string, splits: readonly string[] = [text]) =>
  vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        for (const part of splits) controller.enqueue(encoder.encode(part));
        controller.close();
      },
    }),
  });

const chunksOf = (): { seen: StreamChunk[]; onChunk: OnChunk } => {
  const seen: StreamChunk[] = [];
  return { seen, onChunk: (c) => seen.push(c) };
};

describe("streamComplete", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("asks the endpoint to stream, with usage — Ollama sends none without it", async () => {
    const fetchMock = streamingReply(FIXTURE);
    vi.stubGlobal("fetch", fetchMock);
    await streamComplete("fast", "say hi", () => undefined, route({}));
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: 8000,
    });
  });

  it("keeps Ollama's delta.reasoning OUT of the answer and emits it separately", async () => {
    vi.stubGlobal("fetch", streamingReply(FIXTURE));
    const { seen, onChunk } = chunksOf();

    const out = await streamComplete("fast", "say hi", onChunk, route({}));

    // The whole thinking phase carries content:"" — the answer is content only.
    expect(out.text).toBe("\n\nHello");
    expect(seen.filter((c) => c.kind === "reasoning").map((c) => c.text)).toEqual([
      "\nOkay",
      ",",
      " so",
    ]);
    expect(seen.filter((c) => c.kind === "text").map((c) => c.text)).toEqual([
      "\n\n",
      "Hello",
    ]);
  });

  it("takes token counts from the final choices-less chunk for the ledger", async () => {
    vi.stubGlobal("fetch", streamingReply(FIXTURE));
    const base = route({});
    const query = vi.fn((sql: string, params?: unknown[]) => base.query(sql, params));

    const out = await streamComplete("fast", "say hi", () => undefined, {
      query,
    } as unknown as Executor);

    expect(out.inputTokens).toBe(10);
    expect(out.outputTokens).toBe(213);
    const insert = query.mock.calls.find(([sql]) => sql.includes("INSERT INTO ai_call"));
    expect(insert?.[1]).toEqual(["Ollama", "qwen2.5-coder:14b", "fast", 10, 213]);
  });

  it("reassembles frames split across byte chunks", async () => {
    // A real socket splits mid-JSON; a naive per-read JSON.parse loses tokens.
    const half = Math.floor(FIXTURE.length / 2);
    vi.stubGlobal(
      "fetch",
      streamingReply(FIXTURE, [FIXTURE.slice(0, half), FIXTURE.slice(half)]),
    );
    const out = await streamComplete("fast", "p", () => undefined, route({}));
    expect(out.text).toBe("\n\nHello");
  });

  it("checks the budget before streaming and refuses without a request", async () => {
    const fetchMock = streamingReply(FIXTURE);
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      streamComplete("fast", "p", () => undefined, budgeted({ over_cap: true })),
    ).rejects.toThrow(BudgetExceededError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the same routing refusals as the buffered path", async () => {
    await expect(
      streamComplete("fast", "p", () => undefined, route({ connected: 0 })),
    ).rejects.toThrow(NoModelKeyError);
    await expect(streamComplete("none", "p", () => undefined, route({}))).rejects.toThrow(
      ModelUnavailableError,
    );
    await expect(
      streamComplete("fast", "p", () => undefined, route({ provider: null })),
    ).rejects.toThrow(/No connected provider offers/);
  });

  it("reports the provider's own error rather than a bare failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        text: () => Promise.resolve("model not found"),
      }),
    );
    await expect(streamComplete("fast", "p", () => undefined, route({}))).rejects.toThrow(
      /Ollama answered 404 .*model not found/,
    );
  });

  it("throws EmptyModelOutputError when the model only ever thinks", async () => {
    // deepseek-r1 hitting max_tokens mid-thought: reasoning deltas, no content.
    const thinkingOnly =
      'data: {"choices":[{"delta":{"content":"","reasoning":"hmm"}}]}\n\ndata: [DONE]\n\n';
    vi.stubGlobal("fetch", streamingReply(thinkingOnly));
    await expect(streamComplete("fast", "p", () => undefined, route({}))).rejects.toThrow(
      EmptyModelOutputError,
    );
  });

  it("times out on SILENCE, not on a long answer", async () => {
    vi.stubEnv("AI_TIMEOUT_MS", "60");
    // Two frames 40ms apart with a 60ms idle budget: total 80ms > 60ms, so a
    // total deadline would (wrongly) kill this. The idle clock must not.
    const frame = (t: string) => `data: {"choices":[{"delta":{"content":"${t}"}}]}\n\n`;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        body: new ReadableStream<Uint8Array>({
          async start(controller) {
            const encoder = new TextEncoder();
            for (const t of ["a", "b", "c"]) {
              await new Promise((r) => setTimeout(r, 40));
              controller.enqueue(encoder.encode(frame(t)));
            }
            controller.close();
          },
        }),
      }),
    );
    const out = await streamComplete("fast", "p", () => undefined, route({}));
    expect(out.text).toBe("abc");
  });

  it("raises ModelUnavailableError when the stream goes silent mid-answer", async () => {
    vi.stubEnv("AI_TIMEOUT_MS", "30");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        body: new ReadableStream<Uint8Array>({
          async start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                'data: {"choices":[{"delta":{"content":"a"}}]}\n\n',
              ),
            );
            await new Promise((r) => setTimeout(r, 300)); // then nothing, ever
            controller.close();
          },
        }),
      }),
    );
    await expect(streamComplete("fast", "p", () => undefined, route({}))).rejects.toThrow(
      /sent nothing for 'qwen2\.5-coder:14b' for 30ms.*IDLE budget/s,
    );
  });

  it("streams Anthropic through its SDK, splitting thinking from text", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-env");
    const events = [
      { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "hmm" } },
      { type: "content_block_delta", delta: { type: "text_delta", text: "hi" } },
    ];
    stream.mockReturnValue({
      [Symbol.asyncIterator]: () => events[Symbol.iterator](),
      finalMessage: () =>
        Promise.resolve({
          content: [{ type: "text", text: "hi" }],
          usage: { input_tokens: 3, output_tokens: 4 },
        }),
    });
    const { seen, onChunk } = chunksOf();

    const out = await streamComplete(
      "high",
      "p",
      onChunk,
      route({ provider: "Anthropic", model: "claude-opus-5", base_url: null }),
    );

    expect(out).toEqual({
      text: "hi",
      model: "claude-opus-5",
      provider: "Anthropic",
      inputTokens: 3,
      outputTokens: 4,
    });
    expect(seen).toEqual([
      { kind: "reasoning", text: "hmm" },
      { kind: "text", text: "hi" },
    ]);
  });
});

describe("unfence", () => {
  it("returns the whole trimmed reply when there's no fence at all", () => {
    expect(unfence("  SELECT * WHERE { ?s ?p ?o }  ")).toBe(
      "SELECT * WHERE { ?s ?p ?o }",
    );
  });

  it("extracts a fence that isn't at position 0 (prose before AND after it)", () => {
    // Shape of the captured /api/v1/ask failure: the guard ended up parsing
    // the model's English ("got 'THE'") because the fence wasn't at index 0.
    const raw =
      "Here is the SPARQL query you asked for:\n\n```sparql\nSELECT * WHERE { ?s ?p ?o }\n```\n\nLet me know if you need anything else.";
    expect(unfence(raw)).toBe("SELECT * WHERE { ?s ?p ?o }");
  });

  it("drops a closed <think> block before looking for a fence", () => {
    const raw =
      "<think>let me plan this out...</think>\n```sparql\nSELECT * WHERE { ?s ?p ?o }\n```";
    expect(unfence(raw)).toBe("SELECT * WHERE { ?s ?p ?o }");
  });

  it("drops an unclosed <thinking> opener — the model hit the token ceiling mid-thought", () => {
    const raw = "<thinking>still working through the schema and never got to finish";
    expect(() => unfence(raw)).toThrow(EmptyModelOutputError);
  });

  it("does not apply JSON heuristics — a stray brace in prose is not treated as a fence", () => {
    const raw = "The query would need a { in a filter, but I won't write one.";
    expect(unfence(raw)).toBe(raw);
  });
});

describe("unfenceJson", () => {
  it("extracts a fence wrapped in preamble AND postscript prose", () => {
    // Captured, qwen2.5-coder:14b on ingest.extract.
    const raw =
      'extracted candidate facts based on provided company document:\n\n```json\n{\n  "candidates": []\n}\n```\n\nIn JSON object:\n- `subject`, `predicate`, `object` represent elements identified in document.';
    expect(unfenceJson(raw)).toBe('{\n  "candidates": []\n}');
  });

  it("falls back to the first balanced {...} when there is no fence", () => {
    const raw = 'Sure, here is the JSON: {"candidates": [{"a": 1}]} — hope that helps!';
    expect(unfenceJson(raw)).toBe('{"candidates": [{"a": 1}]}');
  });

  it("throws a named error instead of handing JSON.parse an empty string", () => {
    expect(() => unfenceJson("")).toThrow(EmptyModelOutputError);
    expect(() => unfenceJson("   ")).toThrow(EmptyModelOutputError);
  });
});
