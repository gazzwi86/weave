// @vitest-environment node
/**
 * The framing, not the routes: these pin that a frame split across two network
 * chunks still arrives whole, that a problem+json answer becomes a thrown
 * message rather than a silent no-op, and that `ask` resolves on `result` and
 * rejects on `error`. The routes' own event ORDER is pinned in their route
 * tests.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { ask, postSse } from "./sse-client";

const streamOf = (...parts: string[]): Response =>
  ({
    headers: new Headers({ "content-type": "text/event-stream" }),
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        for (const part of parts) controller.enqueue(encoder.encode(part));
        controller.close();
      },
    }),
  }) as Response;

const problemOf = (detail?: string): Response =>
  ({
    headers: new Headers({ "content-type": "application/problem+json" }),
    json: () =>
      detail === undefined
        ? Promise.reject(new Error("no body"))
        : Promise.resolve({ detail }),
  }) as unknown as Response;

const frame = (event: string, data: unknown): string =>
  `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

const collect = async (res: Response): Promise<{ event: string; data: unknown }[]> => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(res));
  const seen: { event: string; data: unknown }[] = [];
  await postSse("/x", {}, (event, data) => seen.push({ event, data }), "fallback");
  return seen;
};

describe("postSse", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("POSTs JSON and asks for an event stream", async () => {
    const fetchMock = vi.fn().mockResolvedValue(streamOf(frame("done", { ok: true })));
    vi.stubGlobal("fetch", fetchMock);

    await postSse("/api/v1/ask", { question: "hi" }, () => undefined, "fallback");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/ask");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).accept).toBe("text/event-stream");
    expect(init.body).toBe(JSON.stringify({ question: "hi" }));
  });

  it("reassembles a frame split across two network chunks", async () => {
    // The failure this prevents: a naive per-chunk parse drops the token whose
    // `data:` line straddles the boundary.
    const whole = frame("token", { kind: "text", text: "hello" });
    const seen = await collect(
      streamOf(whole.slice(0, 12), whole.slice(12) + frame("result", { done: true })),
    );
    expect(seen).toEqual([
      { event: "token", data: { kind: "text", text: "hello" } },
      { event: "result", data: { done: true } },
    ]);
  });

  it("drops keep-alive pings rather than reporting them as events", async () => {
    const seen = await collect(streamOf(": ping\n\n", frame("result", 1), ": ping\n\n"));
    expect(seen).toEqual([{ event: "result", data: 1 }]);
  });

  it("throws the problem detail when the route answers problem+json", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(problemOf("The question did not validate.")),
    );
    await expect(postSse("/x", {}, () => undefined, "fallback")).rejects.toThrow(
      "The question did not validate.",
    );
  });

  it("falls back to the caller's message when the failure has no detail", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(problemOf()));
    await expect(postSse("/x", {}, () => undefined, "fallback")).rejects.toThrow(
      "fallback",
    );
  });
});

describe("ask", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("resolves with the terminal result and reports phases and tokens on the way", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          streamOf(
            frame("phase", { phase: "generating", attempt: 1 }),
            frame("token", { kind: "reasoning", text: "hmm" }),
            frame("token", { kind: "text", text: "ASK {}" }),
            frame("phase", { phase: "running", attempt: 1 }),
            frame("result", { sparql: "ASK {}", repaired: false }),
          ),
        ),
    );
    const phases: unknown[] = [];
    const tokens: unknown[] = [];

    const answer = await ask("anything", {
      onPhase: (p) => phases.push(p),
      onToken: (t) => tokens.push(t),
    });

    expect(answer).toEqual({ sparql: "ASK {}", repaired: false });
    expect(phases).toEqual([
      { phase: "generating", attempt: 1 },
      { phase: "running", attempt: 1 },
    ]);
    expect(tokens).toEqual([
      { kind: "reasoning", text: "hmm" },
      { kind: "text", text: "ASK {}" },
    ]);
  });

  it("rejects with the terminal error's message", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          streamOf(frame("error", { message: "connect a key", recoverable: true })),
        ),
    );
    await expect(ask("anything")).rejects.toThrow("connect a key");
  });

  it("rejects rather than resolving empty when the stream drops mid-answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(streamOf(frame("phase", { phase: "generating", attempt: 1 }))),
    );
    await expect(ask("anything")).rejects.toThrow(/ended before the query finished/);
  });
});
