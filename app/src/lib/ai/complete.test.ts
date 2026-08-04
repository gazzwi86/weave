// @vitest-environment node
/**
 * Routing, not model behaviour: these pin WHICH provider a tier reaches and how
 * loudly it fails when none can serve it. No live endpoint is touched — BOTH
 * providers are asserted through a stubbed `fetch` returning real `Response`
 * objects, so what is under test is the bytes on the wire rather than a mocked
 * client's idea of them.
 */
import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import type { Executor } from "../db/pool";

import {
  BudgetExceededError,
  complete,
  EmptyModelOutputError,
  isAiConfigError,
  MAX_STEPS,
  ModelUnavailableError,
  NoModelKeyError,
  type OnChunk,
  StepBudgetError,
  streamComplete,
  type StreamChunk,
  unfence,
  unfenceJson,
} from "./complete";
import { encryptKey } from "./keys";

/**
 * The Anthropic provider honours ANTHROPIC_BASE_URL (it always has — the old
 * SDK read the same variable). Dev shells set it, so pin it here: the routing
 * under test is the DB's, not the environment's.
 */
const anthropicRoute = (): Executor => {
  vi.stubEnv("ANTHROPIC_BASE_URL", "https://api.anthropic.com/v1");
  return route({ provider: "Anthropic", model: "claude-opus-5", base_url: null });
};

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

const okReply = (body: unknown) => vi.fn().mockResolvedValue(Response.json(body));

/** The same body on EVERY call — a `Response` body reads once, so the tool-loop
 * cases need a fresh one per request rather than one shared object. */
const repeatedly = (body: unknown) => vi.fn(() => Promise.resolve(Response.json(body)));

const failReply = (status: number, detail: string) =>
  vi.fn().mockResolvedValue(new Response(detail, { status }));

const CHAT = {
  choices: [{ message: { content: "hello from ollama" } }],
  usage: { prompt_tokens: 11, completion_tokens: 7 },
};

/** HTTP header names are case-insensitive; the SDK spells this one capitalised. */
const bearer = (init: RequestInit): string | undefined =>
  Object.entries(init.headers as Record<string, string>).find(
    ([k]) => k.toLowerCase() === "authorization",
  )?.[1];

/** Anthropic's `/v1/messages` reply, buffered. */
const ANTHROPIC_MESSAGE = {
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "claude-opus-5",
  content: [{ type: "text", text: "hi" }],
  stop_reason: "end_turn",
  usage: { input_tokens: 3, output_tokens: 4 },
};

/**
 * The same reply as an event stream: a thinking block, then a text block, then
 * the output-token count in `message_delta`. Thinking and text arrive as
 * distinct block types, which is why the reasoning/text split on this provider
 * is the transport's and not a heuristic.
 */
const ANTHROPIC_STREAM = [
  'data: {"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","model":"claude-opus-5","content":[],"usage":{"input_tokens":3,"output_tokens":0}}}',
  'data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}',
  'data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"hmm"}}',
  'data: {"type":"content_block_stop","index":0}',
  'data: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}',
  'data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"hi"}}',
  'data: {"type":"content_block_stop","index":1}',
  'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":4}}',
  'data: {"type":"message_stop"}',
  "",
].join("\n\n");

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
    expect(bearer(init)).toBe("Bearer sk-open");
  });

  it("calls Anthropic through its own provider and keeps its token counts", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-env");
    const fetchMock = okReply(ANTHROPIC_MESSAGE);
    vi.stubGlobal("fetch", fetchMock);

    const out = await complete("high", "p", anthropicRoute());

    expect(out).toEqual({
      text: "hi",
      model: "claude-opus-5",
      provider: "Anthropic",
      inputTokens: 3,
      outputTokens: 4,
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(JSON.parse(init.body as string)).toMatchObject({
      model: "claude-opus-5",
      max_tokens: 8000,
    });
  });

  it("throws NoModelKeyError when no provider is connected at all", async () => {
    await expect(complete("fast", "p", route({ connected: 0 }))).rejects.toThrow(
      NoModelKeyError,
    );
  });

  it("throws NoModelKeyError when the routed Anthropic row holds no key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    await expect(complete("high", "p", anthropicRoute())).rejects.toThrow(
      NoModelKeyError,
    );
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
    vi.stubGlobal("fetch", failReply(404, "model not found"));
    await expect(complete("fast", "p", route({}))).rejects.toThrow(
      /Ollama answered 404 .*model not found/,
    );
  });

  it("refuses an OpenAI-compatible answer that carries no message", async () => {
    vi.stubGlobal("fetch", okReply({ choices: [{ message: {} }] }));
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

const sse = (body: ReadableStream<Uint8Array>) =>
  new Response(body, { headers: { "content-type": "text/event-stream" } });

/** A fetch stub whose body streams `text` in the byte slices `splits` describes —
 * the point being that SSE frames do not arrive on chunk boundaries. */
const streamingReply = (text: string, splits: readonly string[] = [text]) =>
  vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
    Promise.resolve(
      sse(
        new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder();
            for (const part of splits) controller.enqueue(encoder.encode(part));
            controller.close();
          },
        }),
      ),
    ),
  );

/** The same, but with `gapMs` of silence before each frame. */
const pacedReply = (frames: readonly string[], gapMs: number) =>
  vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
    Promise.resolve(
      sse(
        new ReadableStream<Uint8Array>({
          async start(controller) {
            const encoder = new TextEncoder();
            for (const frame of frames) {
              await new Promise((r) => setTimeout(r, gapMs));
              controller.enqueue(encoder.encode(frame));
            }
            controller.close();
          },
        }),
      ),
    ),
  );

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
    const [, init] = fetchMock.mock.calls[0];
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
    vi.stubGlobal("fetch", failReply(404, "model not found"));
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
    vi.stubEnv("AI_TIMEOUT_MS", "200");
    // Three frames 130ms apart with a 200ms idle budget: total 390ms, so a
    // total deadline would (wrongly) kill this. The idle clock must not.
    const frame = (t: string) => `data: {"choices":[{"delta":{"content":"${t}"}}]}\n\n`;
    vi.stubGlobal("fetch", pacedReply(["a", "b", "c"].map(frame), 130));
    const out = await streamComplete("fast", "p", () => undefined, route({}));
    expect(out.text).toBe("abc");
  });

  it("raises ModelUnavailableError when the stream goes silent mid-answer", async () => {
    vi.stubEnv("AI_TIMEOUT_MS", "50");
    vi.stubGlobal(
      "fetch",
      pacedReply(
        [
          'data: {"choices":[{"delta":{"content":"a"}}]}\n\n',
          // 400ms later, which the 50ms idle budget must not wait for.
          'data: {"choices":[{"delta":{"content":"b"}}]}\n\n',
        ],
        400,
      ),
    );
    await expect(streamComplete("fast", "p", () => undefined, route({}))).rejects.toThrow(
      /sent nothing for 'qwen2\.5-coder:14b' for 50ms.*IDLE budget/s,
    );
  });

  it("streams Anthropic through its own provider, splitting thinking from text", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-env");
    vi.stubGlobal("fetch", streamingReply(ANTHROPIC_STREAM));
    const { seen, onChunk } = chunksOf();

    const out = await streamComplete("high", "p", onChunk, anthropicRoute());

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

/**
 * The tool loop, at the wire level like everything else here: a provider that
 * answers every request with the SAME tool call is exactly the model this
 * budget exists to stop, and it needs no mock of the SDK to reproduce.
 */
describe("the tool step budget", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  /** One OpenAI-compatible reply asking for `search` and nothing else. */
  const TOOL_CALL = {
    choices: [
      {
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "c1",
              type: "function",
              function: { name: "search", arguments: '{"query":"refund"}' },
            },
          ],
        },
        finish_reason: "tool_calls",
      },
    ],
    usage: { prompt_tokens: 1, completion_tokens: 1 },
  };

  const searchTool = () => ({
    search: {
      description: "find things",
      inputSchema: z.object({ query: z.string() }),
      execute: () => Promise.resolve("[]"),
    },
  });

  it("stops a model that never stops looking things up, and says which tool", async () => {
    const fetchMock = repeatedly(TOOL_CALL);
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      complete("fast", "p", route({}), { tools: searchTool() }),
    ).rejects.toThrow(StepBudgetError);
    // Cut at the budget, not left to run: MAX_STEPS requests, no more.
    expect(fetchMock.mock.calls).toHaveLength(MAX_STEPS);
  });

  it("names the model and the tool, and reads as a settings problem, not a 500", async () => {
    vi.stubGlobal("fetch", repeatedly(TOOL_CALL));

    const failure = await complete("fast", "p", route({}), {
      tools: searchTool(),
    }).catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(StepBudgetError);
    expect((failure as Error).message).toContain("qwen2.5-coder:14b");
    expect((failure as Error).message).toContain("search");
    // Recoverable by changing a setting, so it joins the family every SSE route
    // already marks `recoverable: true`.
    expect(isAiConfigError(failure)).toBe(true);
  });

  /** One streamed step that asks for `search`, then ends the step on tool-calls. */
  const TOOL_STEP = [
    'data: {"choices":[{"index":0,"delta":{"role":"assistant","tool_calls":[{"index":0,"id":"c1","type":"function","function":{"name":"search","arguments":"{\\"query\\":\\"refund\\"}"}}]},"finish_reason":null}]}',
    'data: {"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}',
    "data: [DONE]",
    "",
  ].join("\n\n");

  /** The step after it: the model finally writes the answer. */
  const ANSWER_STEP = [
    'data: {"choices":[{"index":0,"delta":{"content":"SELECT 1"},"finish_reason":null}]}',
    'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}',
    "data: [DONE]",
    "",
  ].join("\n\n");

  it("reports every streamed lookup, with the argument, before the answer arrives", async () => {
    const fetchMock = vi
      .fn<(url: string, init: RequestInit) => Promise<Response>>()
      .mockImplementationOnce(() => streamingReply(TOOL_STEP)("u", {}))
      .mockImplementationOnce(() => streamingReply(ANSWER_STEP)("u", {}));
    vi.stubGlobal("fetch", fetchMock);
    const seen: { name: string; phase: string; detail?: string }[] = [];

    const out = await streamComplete("fast", "p", () => undefined, route({}), {
      tools: searchTool(),
      onTool: (a) => seen.push(a),
    });

    expect(out.text).toBe("SELECT 1");
    // The whole point: a `call` lands the moment the model asks, naming what it
    // is looking for, and a `result` lands when the answer is back. Between them
    // the stream carries nothing else, which is the silence this reports over.
    expect(seen).toEqual([
      { name: "search", phase: "call", detail: "query: refund" },
      { name: "search", phase: "result", detail: undefined },
    ]);
  });

  it("sends no tools at all when the caller declares none", async () => {
    const fetchMock = okReply(CHAT);
    vi.stubGlobal("fetch", fetchMock);

    await complete("fast", "p", route({}));

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).not.toHaveProperty("tools");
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
