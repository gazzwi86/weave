/**
 * The one place a model gets called for single-shot prompts (extraction,
 * NL→SPARQL, distillation, interviews). The Agent SDK was evaluated and rejected
 * for interviews (see engine.ts) — interviews call this same function per turn.
 *
 * A prompt asks for a TIER, never a model id: `high` or `fast` resolves at call
 * time to whatever Settings → Models has selected (`model_tier.selected`), and
 * that model is routed to whichever CONNECTED provider catalogued it (0021's
 * `provider_model`). Anthropic goes through its SDK; everything that stored a
 * base URL — Ollama, OpenAI, the gateways — goes through the OpenAI-compatible
 * `POST {baseUrl}/chat/completions`, with a bearer token only when a key exists
 * (keyless is legitimate: the endpoint is the credential boundary). Nothing is
 * ever substituted: a model no connected provider offers halts the run, the same
 * stance the tier-save route takes.
 *
 * Every call returns its token counts. This function is the single choke point
 * where model, provider and usage are all in scope, so the cost/budget hook
 * records from HERE (./budget.ts, 0022): the budget is checked before the call
 * and the ledger row written after it, and call sites still just take `.text`.
 */
import Anthropic from "@anthropic-ai/sdk";

import { getPool, type Executor } from "../db/pool";

import { BudgetExceededError, checkBudget, recordCall } from "./budget";
import { decryptKey } from "./keys";

export { BudgetExceededError } from "./budget";

/** What a prompt declares in its frontmatter. `none` is never sent to a model. */
export type Tier = "high" | "fast" | "none";

export class NoModelKeyError extends Error {
  constructor() {
    super("No model key is connected — AI surfaces are paused (connect a key).");
    this.name = "NoModelKeyError";
  }
}

/**
 * A provider IS connected, but it cannot serve this tier: nothing is selected,
 * nobody catalogues the selected model, or the endpoint refused the call. Loud
 * on purpose — the alternative would be silently answering from a different
 * model than the workspace chose.
 */
export class ModelUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelUnavailableError";
  }
}

/**
 * The "AI cannot run, and it is workspace configuration rather than a bug"
 * family — the failures every call site turns into a 4xx (or a quiet skip)
 * instead of letting them 500. Every member is recoverable by someone changing
 * a setting (connect a key, pick a model that's actually served, lower
 * OLLAMA_CONTEXT_LENGTH, pick a model that doesn't come back empty) and none
 * is worth a retry. `ModelUnavailableError` covers a connected-but-wrong-tier
 * routing failure AND the request-timeout path; `EmptyModelOutputError` is a
 * model returning nothing usable, which the user fixes the same way — pick a
 * different model in Settings — not a server fault.
 */
export const isAiConfigError = (e: unknown): e is Error =>
  e instanceof NoModelKeyError ||
  e instanceof BudgetExceededError ||
  e instanceof ModelUnavailableError ||
  e instanceof EmptyModelOutputError;

export interface Completion {
  text: string;
  /** The model actually called, for provenance. */
  model: string;
  provider: string;
  inputTokens: number;
  outputTokens: number;
}

/**
 * One increment of a streamed reply. `reasoning` is a thinking token and is
 * NEVER concatenated into `Completion.text` — it is emitted separately because
 * on a reasoning model it is the only progress signal for the first ten-odd
 * seconds, and dropping it puts the user back in front of a static button with
 * a hung model indistinguishable from a slow one.
 */
export interface StreamChunk {
  kind: "text" | "reasoning";
  text: string;
}

export type OnChunk = (chunk: StreamChunk) => void;

// Reasoning models (qwen3.5, deepseek-r1...) spend thousands of tokens
// thinking before they write the answer — 2000 was a Claude-era number that
// starved them mid-thought (finish_reason: "length", zero content). Local
// inference is free, so there's no cost argument for keeping it low.
const MAX_TOKENS = 8000;

// Ollama loading a model at its full configured context (e.g. 131072) can run
// at a fraction of a token/sec. Left uncapped, that reads as a hung request
// until undici's headersTimeout fires ~5 minutes in with an unrecognised
// error. This gives it a name and a configurable ceiling. 300s (not the old
// 120s) because local 14B reasoning models legitimately spend that long
// thinking — a false timeout on a slow-but-working model is worse than the
// wait. Read at call time (like the ANTHROPIC_API_KEY override below), not at
// module load, so it stays configurable without a restart-order dependency.
//
// It means two different things, deliberately. On the BUFFERED path it is a
// total deadline — there is one response and nothing to observe until it
// lands, so total duration is the only measure available. On the STREAMING
// path it is an IDLE deadline: time-to-first-chunk, then the gap between
// chunks. A total deadline would be a lie when streaming, because a long
// answer is not a hang — a 90s reply that arrives token by token is working,
// while thirty seconds of silence is not, whether it happens at second 2 or
// second 200. The idle clock catches the real failure (the model stopped) and
// stops punishing the real success (the model is verbose).
function aiTimeoutMs(): number {
  return Number(process.env.AI_TIMEOUT_MS ?? 300_000);
}

// One row per tier always exists (0003); the provider join is LEFT so that
// "selected but nobody offers it" arrives as a null provider rather than as no
// row, which is a different failure with a different message.
// ponytail: ORDER BY p.name picks alphabetically when two connected providers
// both offer the model. Add a preference column only if that ever matters.
const ROUTE_SQL = `
  SELECT t.selected AS model, p.name AS provider, p.base_url, p.api_key_enc,
         (SELECT count(*)::int FROM ai_provider WHERE status = 'connected') AS connected
  FROM model_tier t
  LEFT JOIN provider_model m ON m.model = t.selected
  LEFT JOIN ai_provider p ON p.name = m.provider AND p.status = 'connected'
  WHERE t.tier = $1
  ORDER BY p.name NULLS LAST
  LIMIT 1`;

interface RouteRow {
  model: string | null;
  provider: string | null;
  base_url: string | null;
  api_key_enc: string | null;
  connected: number;
}

interface Route {
  model: string;
  provider: string;
  baseUrl: string | null;
  apiKey: string | undefined;
}

async function resolveRoute(tier: "high" | "fast", x: Executor): Promise<Route> {
  const { rows } = await x.query<RouteRow>(ROUTE_SQL, [tier]);
  // ponytail: no "row missing" branch. 0003 creates one row per tier and only
  // 0021 has touched them since, so a missing row is a broken migration, and a
  // TypeError here says that louder than a handled message would.
  const row = rows[0];
  // Nothing connected at all IS the §7 degraded state, not a misconfiguration.
  if (row.connected === 0) throw new NoModelKeyError();
  if (row.model === null) {
    throw new ModelUnavailableError(
      `No model is selected for the '${tier}' tier — choose one in Settings → Models.`,
    );
  }
  if (row.provider === null) {
    throw new ModelUnavailableError(
      `No connected provider offers '${row.model}' (the '${tier}' tier) — reconnect ` +
        `the provider that serves it, or pick another model in Settings → Models.`,
    );
  }
  return {
    model: row.model,
    provider: row.provider,
    baseUrl: row.base_url,
    apiKey: row.api_key_enc === null ? undefined : decryptKey(row.api_key_enc),
  };
}

async function completeAnthropic(route: Route, prompt: string): Promise<Completion> {
  // The env override self-hosters get (.SPEC.md §7); the provider row still has
  // to be connected, because the tier's model comes from its catalogue.
  const env = process.env.ANTHROPIC_API_KEY;
  const apiKey = env !== undefined && env !== "" ? env : route.apiKey;
  if (apiKey === undefined) throw new NoModelKeyError();
  const msg = await new Anthropic({ apiKey }).messages.create({
    model: route.model,
    max_tokens: MAX_TOKENS,
    messages: [{ role: "user", content: prompt }],
  });
  return {
    text: msg.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join(""),
    model: route.model,
    provider: route.provider,
    inputTokens: msg.usage.input_tokens,
    outputTokens: msg.usage.output_tokens,
  };
}

interface ChatReply {
  choices?: { message?: { content?: unknown } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/** Ollama, OpenAI and the gateways all answer this shape (idiom from catalog.ts). */
async function completeOpenAiCompatible(
  route: Route,
  baseUrl: string,
  prompt: string,
): Promise<Completion> {
  const url = `${baseUrl.replace(/\/$/, "")}/chat/completions`;
  const startedAt = Date.now();
  const timeoutMs = aiTimeoutMs();
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(route.apiKey === undefined
          ? {}
          : { authorization: `Bearer ${route.apiKey}` }),
      },
      body: JSON.stringify({
        model: route.model,
        max_tokens: MAX_TOKENS,
        messages: [{ role: "user", content: prompt }],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
      const elapsedSecs = ((Date.now() - startedAt) / 1000).toFixed(1);
      throw new ModelUnavailableError(
        `${route.provider} did not answer for '${route.model}' within ${String(timeoutMs)}ms ` +
          `(waited ${elapsedSecs}s) — that's a generous default, so this model is genuinely stuck, ` +
          `not just thinking. A likely cause on Ollama is the model loading at a large configured ` +
          `context (OLLAMA_CONTEXT_LENGTH) — that can spend tens of GB of RAM and drop throughput ` +
          `to a fraction of a token/sec. Lower OLLAMA_CONTEXT_LENGTH, or raise AI_TIMEOUT_MS.`,
      );
    }
    throw e;
  }
  if (!res.ok) {
    const detail = await res.text();
    throw new ModelUnavailableError(
      `${route.provider} answered ${String(res.status)} for '${route.model}' at ${url}: ${detail}`,
    );
  }
  const body = (await res.json()) as ChatReply;
  const text = body.choices?.[0]?.message?.content;
  if (typeof text !== "string") {
    throw new ModelUnavailableError(
      `${route.provider} answered without a message for '${route.model}'.`,
    );
  }
  return {
    text,
    model: route.model,
    provider: route.provider,
    inputTokens: body.usage?.prompt_tokens ?? 0,
    outputTokens: body.usage?.completion_tokens ?? 0,
  };
}

/**
 * Anthropic's SDK streaming API. Text deltas and thinking deltas arrive as
 * distinct event types, so the separation `StreamChunk` promises is the
 * transport's own, not something reconstructed here.
 */
async function streamAnthropic(
  route: Route,
  prompt: string,
  onChunk: OnChunk,
): Promise<Completion> {
  const env = process.env.ANTHROPIC_API_KEY;
  const apiKey = env !== undefined && env !== "" ? env : route.apiKey;
  if (apiKey === undefined) throw new NoModelKeyError();
  // ponytail: the SDK's own request timeout, not the per-chunk idle clock the
  // OpenAI-compatible path runs. It is a socket-inactivity timeout underneath,
  // which is the same guarantee for a stream; swap in a manual watchdog only if
  // a hosted model is ever seen dribbling keep-alive bytes without content.
  const stream = new Anthropic({ apiKey }).messages.stream(
    {
      model: route.model,
      max_tokens: MAX_TOKENS,
      messages: [{ role: "user", content: prompt }],
    },
    { timeout: aiTimeoutMs() },
  );
  for await (const event of stream) {
    if (event.type !== "content_block_delta") continue;
    if (event.delta.type === "text_delta") {
      onChunk({ kind: "text", text: event.delta.text });
    } else if (event.delta.type === "thinking_delta") {
      onChunk({ kind: "reasoning", text: event.delta.thinking });
    }
  }
  const msg = await stream.finalMessage();
  const text = msg.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");
  if (text === "") throw new EmptyModelOutputError();
  return {
    text,
    model: route.model,
    provider: route.provider,
    inputTokens: msg.usage.input_tokens,
    outputTokens: msg.usage.output_tokens,
  };
}

interface StreamDelta {
  choices?: {
    delta?: { content?: unknown; reasoning?: unknown; reasoning_content?: unknown };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/** One raw SSE line → its payload object; null for pings, blanks and `[DONE]`. */
function parseDataLine(line: string): StreamDelta | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return null;
  const payload = trimmed.slice("data:".length).trim();
  if (payload === "" || payload === "[DONE]") return null;
  try {
    return JSON.parse(payload) as StreamDelta;
  } catch {
    // A half-written line is a framing bug, not a model failure — the next
    // read will carry a whole one.
    return null;
  }
}

interface Accumulated {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

/**
 * Applies one parsed chunk. Verified live against Ollama 0.x `/v1` on
 * deepseek-r1:14b: thinking arrives as `delta.reasoning` with `delta.content`
 * an empty string for the whole thinking phase, so concatenating `content`
 * alone yields the answer and nothing else. DeepSeek's own API spells the same
 * field `reasoning_content`; both are read, because no provider is privileged.
 */
function applyDelta(chunk: StreamDelta, acc: Accumulated, onChunk: OnChunk): void {
  const delta = chunk.choices?.[0]?.delta;
  const reasoning = delta?.reasoning ?? delta?.reasoning_content;
  if (typeof reasoning === "string" && reasoning !== "") {
    onChunk({ kind: "reasoning", text: reasoning });
  }
  const content = delta?.content;
  if (typeof content === "string" && content !== "") {
    acc.text += content;
    onChunk({ kind: "text", text: content });
  }
  // Ollama sends usage ONLY when `stream_options.include_usage` is set, in a
  // final chunk whose `choices` is empty — verified live. Without it the ledger
  // would silently record zeros for every streamed call.
  if (chunk.usage !== undefined) {
    acc.inputTokens = chunk.usage.prompt_tokens ?? 0;
    acc.outputTokens = chunk.usage.completion_tokens ?? 0;
  }
}

async function readStream(
  body: ReadableStream<Uint8Array>,
  acc: Accumulated,
  onChunk: OnChunk,
  bump: () => void,
  signal: AbortSignal,
): Promise<void> {
  const reader = body.getReader();
  // Cancelling the reader is what actually unblocks a pending `read()`. The
  // fetch signal alone is not enough: a proxy (or a gateway sending its own
  // keep-alives) can hold the socket open while the model behind it has
  // stopped, and then the request never aborts even though the answer has.
  signal.addEventListener("abort", () => void reader.cancel(), { once: true });
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bump(); // a chunk arrived: the idle clock restarts
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const parsed = parseDataLine(line);
      if (parsed !== null) applyDelta(parsed, acc, onChunk);
    }
  }
}

/** `POST {baseUrl}/chat/completions` with `stream: true` — Ollama, the gateways
 * and OpenAI itself all answer the same `data: ` line framing. */
async function streamOpenAiCompatible(
  route: Route,
  baseUrl: string,
  prompt: string,
  onChunk: OnChunk,
): Promise<Completion> {
  const url = `${baseUrl.replace(/\/$/, "")}/chat/completions`;
  const timeoutMs = aiTimeoutMs();
  // The idle timer is the ONLY thing that aborts this controller, so
  // `signal.aborted` is exactly "the model went quiet" — no second flag to keep
  // in step with it.
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const bump = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);
  };
  bump(); // the clock starts at the request, so it covers time-to-first-chunk
  const acc: Accumulated = { text: "", inputTokens: 0, outputTokens: 0 };
  const stalled = (): ModelUnavailableError =>
    new ModelUnavailableError(
      `${route.provider} sent nothing for '${route.model}' for ${String(timeoutMs)}ms. ` +
        `While streaming, AI_TIMEOUT_MS is an IDLE budget, not a total one — a long ` +
        `answer is fine, silence is not. A likely cause on Ollama is the model loading ` +
        `at a large configured context (OLLAMA_CONTEXT_LENGTH). Lower it, or raise ` +
        `AI_TIMEOUT_MS.`,
    );
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(route.apiKey === undefined
          ? {}
          : { authorization: `Bearer ${route.apiKey}` }),
      },
      body: JSON.stringify({
        model: route.model,
        max_tokens: MAX_TOKENS,
        messages: [{ role: "user", content: prompt }],
        stream: true,
        stream_options: { include_usage: true },
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const detail = await res.text();
      throw new ModelUnavailableError(
        `${route.provider} answered ${String(res.status)} for '${route.model}' at ${url}: ${detail}`,
      );
    }
    if (res.body === null) {
      throw new ModelUnavailableError(
        `${route.provider} answered without a body for '${route.model}'.`,
      );
    }
    await readStream(res.body, acc, onChunk, bump, controller.signal);
  } catch (e) {
    if (controller.signal.aborted) throw stalled();
    throw e;
  } finally {
    clearTimeout(timer);
  }
  // Cancelling the reader ends the loop cleanly rather than throwing, so the
  // stall has to be re-checked here too — a half-written answer is a failure,
  // not a short one.
  if (controller.signal.aborted) throw stalled();
  // Reasoning-only output (a model that spent its whole ceiling thinking) lands
  // here, which is exactly what EmptyModelOutputError describes.
  if (acc.text === "") throw new EmptyModelOutputError();
  return {
    text: acc.text,
    model: route.model,
    provider: route.provider,
    inputTokens: acc.inputTokens,
    outputTokens: acc.outputTokens,
  };
}

/**
 * Everything both paths owe the workspace regardless of transport: the tier
 * check, the route, the budget pre-check (before the call, never after —
 * refusing a call that already cost money would be theatre) and the ledger row.
 */
async function routed(
  tier: Tier,
  x: Executor,
  call: (route: Route) => Promise<Completion>,
): Promise<Completion> {
  if (tier === "none") {
    throw new ModelUnavailableError(
      "This prompt declares tier 'none' — it is not written to be sent to a model.",
    );
  }
  const route = await resolveRoute(tier, x);
  const budget = await checkBudget(x);
  const done = await call(route);
  await recordCall(
    budget,
    {
      provider: done.provider,
      model: done.model,
      tier,
      inputTokens: done.inputTokens,
      outputTokens: done.outputTokens,
    },
    x,
  );
  return done;
}

/**
 * One prompt in, text plus usage out. Throws NoModelKeyError in the degraded
 * state (no provider connected), ModelUnavailableError when a connected
 * provider cannot serve the tier, and BudgetExceededError when the workspace
 * has spent its capped budget with the hard stop on.
 */
export async function complete(
  tier: Tier,
  prompt: string,
  x: Executor = getPool(),
): Promise<Completion> {
  return routed(tier, x, (route) =>
    route.provider === "Anthropic"
      ? completeAnthropic(route, prompt)
      : completeOpenAiCompatible(route, requireBaseUrl(route), prompt),
  );
}

/**
 * `complete()` with the reply handed over as it arrives. Same routing, same
 * budget pre-check, same ledger row, same error family — the only differences
 * are that `onChunk` fires per increment and that AI_TIMEOUT_MS becomes an idle
 * budget (see `aiTimeoutMs`).
 *
 * The resolved `Completion.text` is the answer ONLY: reasoning never enters it,
 * on either provider. Callers that need the whole reply to work on (`unfence`
 * a query, store an utterance) keep using the return value exactly as before.
 *
 * Reserved for surfaces with a human watching the stream — extraction, drift,
 * insights and rule-drafting have no watcher and stay on `complete()`, where a
 * total deadline is the honest measure.
 */
export async function streamComplete(
  tier: Tier,
  prompt: string,
  onChunk: OnChunk,
  x: Executor = getPool(),
): Promise<Completion> {
  return routed(tier, x, (route) =>
    route.provider === "Anthropic"
      ? streamAnthropic(route, prompt, onChunk)
      : streamOpenAiCompatible(route, requireBaseUrl(route), prompt, onChunk),
  );
}

function requireBaseUrl(route: Route): string {
  if (route.baseUrl === null) {
    throw new ModelUnavailableError(
      `Provider '${route.provider}' offers '${route.model}' but stored no base URL to call.`,
    );
  }
  return route.baseUrl;
}

/** The model returned nothing usable once reasoning and fences were stripped. */
export class EmptyModelOutputError extends Error {
  constructor() {
    super("The model's reply was empty after removing reasoning and code fences.");
    this.name = "EmptyModelOutputError";
  }
}

// Some gateways put reasoning inline in `content` (Ollama's own /v1 puts it in
// a separate `message.reasoning` field instead — see complete.test.ts — but
// nothing here can rely on that across every OpenAI-compatible endpoint). A
// model that hits the token ceiling mid-thought leaves the opener with no
// closer, so that case is dropped from the opener to end of string too.
const CLOSED_THINK_RE = /<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi;
const OPEN_THINK_RE = /<think(?:ing)?>[\s\S]*$/gi;

function stripReasoning(text: string): string {
  return text.replace(CLOSED_THINK_RE, "").replace(OPEN_THINK_RE, "").trim();
}

// Anywhere in the string, not just at position 0 — local models routinely wrap
// the answer in a preamble and/or a postscript. Hand-scanned rather than a
// single regex: an optional `\w*\n?` language tag followed by `[\s\S]*?`
// content is exactly the adjacent-overlapping-quantifier shape linters (and
// real engines) flag for catastrophic backtracking.
function firstFence(text: string): string | null {
  const start = text.indexOf("```");
  if (start === -1) return null;
  let contentStart = start + 3;
  const nextNewline = text.indexOf("\n", contentStart);
  // A bare word (the language tag, e.g. "json") before the newline belongs to
  // the opener, not the content.
  if (nextNewline !== -1 && /^\w*$/.test(text.slice(contentStart, nextNewline))) {
    contentStart = nextNewline + 1;
  }
  const end = text.indexOf("```", contentStart);
  if (end === -1) return null;
  return text.slice(contentStart, end).trim();
}

/** The first balanced `{...}` substring, for JSON callers with no fence at all. */
function firstBalancedBraces(text: string): string | null {
  const start = text.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/**
 * Model output sometimes arrives fenced, wrapped in prose, or both. The
 * payload is whatever's inside the first fence; with no fence at all, it's the
 * whole (reasoning-stripped) reply, same as before — callers that need JSON
 * out of unfenced prose want `unfenceJson`, not this.
 */
export function unfence(text: string): string {
  const stripped = stripReasoning(text);
  const out = firstFence(stripped) ?? stripped;
  if (out === "") throw new EmptyModelOutputError();
  return out;
}

/**
 * Same as `unfence`, but for JSON callers only: with no fence, fall back to
 * the first balanced `{...}` rather than handing raw prose to `JSON.parse`.
 * SPARQL callers must not get this heuristic — a `{` is meaningless there.
 */
export function unfenceJson(text: string): string {
  const stripped = stripReasoning(text);
  const out = firstFence(stripped) ?? firstBalancedBraces(stripped) ?? stripped;
  if (out === "") throw new EmptyModelOutputError();
  return out;
}
