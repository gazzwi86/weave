/**
 * The browser half of ./sse.ts. `EventSource` cannot POST and every streaming
 * route here is a POST, so this is a hand-rolled fetch + ReadableStream reader —
 * one copy, shared by the interview turn and the ask loop, rather than one per
 * container.
 *
 * A streaming route answers `text/event-stream` on success and RFC 9457
 * problem+json on a validation/auth/not-found failure, so the CONTENT-TYPE
 * decides which reader runs, not just `res.ok`.
 */

import type {
  AskErrorEvent,
  AskPhaseEvent,
  AskResponse,
  AskTokenEvent,
  AskToolEvent,
} from "../schemas/ask";

/** One `event: X\ndata: Y\n\n` block → `{event, data}`, or null for a keep-alive ping. */
function parseSseBlock(block: string): { event: string; data: unknown } | null {
  const eventLine = /^event: (.+)$/m.exec(block);
  const dataLine = /^data: (.+)$/m.exec(block);
  if (eventLine === null || dataLine === null) return null;
  return { event: eventLine[1], data: JSON.parse(dataLine[1]) as unknown };
}

export async function postSse(
  path: string,
  body: unknown,
  onEvent: (event: string, data: unknown) => void,
  fallbackMessage: string,
): Promise<void> {
  const res = await fetch(path, {
    method: "POST",
    headers: { accept: "text/event-stream", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!(res.headers.get("content-type") ?? "").includes("text/event-stream")) {
    const problem: unknown = await res.json().catch(() => null);
    const detail =
      problem !== null && typeof problem === "object" && "detail" in problem
        ? String((problem as { detail?: unknown }).detail)
        : undefined;
    throw new Error(detail ?? fallbackMessage);
  }
  const reader = res.body?.getReader();
  if (reader === undefined) return;
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";
    for (const block of blocks) {
      const parsed = parseSseBlock(block);
      if (parsed !== null) onEvent(parsed.event, parsed.data);
    }
  }
}

/** What a caller of `ask` can watch while it runs. All optional: a container
 * that only wants the answer passes nothing and still gets the promise. */
export interface AskProgress {
  onPhase?: (phase: AskPhaseEvent) => void;
  onToken?: (token: AskTokenEvent) => void;
  /** The model reaching into the graph — see `AskToolEventSchema`'s doc. */
  onTool?: (tool: AskToolEvent) => void;
}

/**
 * `POST /api/v1/ask` reduced to the promise callers had before it streamed:
 * resolves with the terminal `result`, rejects on the terminal `error`. The
 * live half is opt-in through `progress` — see `@/lib/schemas/ask` for the
 * contract these events belong to.
 */
export async function ask(
  question: string,
  progress: AskProgress = {},
): Promise<AskResponse> {
  let answer: AskResponse | undefined;
  let failure: Error | undefined;
  await postSse(
    "/api/v1/ask",
    { question },
    (event, data) => {
      if (event === "phase") progress.onPhase?.(data as AskPhaseEvent);
      else if (event === "token") progress.onToken?.(data as AskTokenEvent);
      else if (event === "tool") progress.onTool?.(data as AskToolEvent);
      else if (event === "result") answer = data as AskResponse;
      else if (event === "error") failure = new Error((data as AskErrorEvent).message);
    },
    "The question could not be answered.",
  );
  if (failure !== undefined) throw failure;
  if (answer === undefined) {
    // The stream closed with neither terminal event — a dropped connection, not
    // a model failure. Saying so beats resolving with an empty answer.
    throw new Error("The answer stream ended before the query finished.");
  }
  return answer;
}
