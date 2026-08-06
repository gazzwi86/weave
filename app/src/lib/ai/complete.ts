/**
 * The one place a model gets called for single-shot prompts (extraction,
 * NL→SPARQL, distillation, interviews). The Agent SDK was evaluated and rejected
 * for interviews (see engine.ts) — interviews call this same function per turn.
 *
 * A prompt asks for a TIER, never a model id: `high` or `fast` resolves at call
 * time to whatever Settings → Models has selected (`model_tier.selected`), and
 * that model is routed to whichever CONNECTED provider catalogued it (0021's
 * `provider_model`). Routing is OURS and stays ours: the AI SDK is handed a
 * model instance this file chose, it never chooses one. Anthropic goes through
 * `@ai-sdk/anthropic`; everything that stored a base URL — Ollama, OpenAI, the
 * gateways — goes through `@ai-sdk/openai-compatible`, which is
 * `POST {baseUrl}/chat/completions` with a bearer token only when a key exists
 * (keyless is legitimate: the endpoint is the credential boundary). Nothing is
 * ever substituted: a model no connected provider offers halts the run, the same
 * stance the tier-save route takes.
 *
 * TOOLS ARE THE PROMPT'S, NOT THIS FILE'S. A prompt declares `tools:` in its
 * frontmatter, the loader checks the names against the registry, and the call site
 * turns them into a `ToolSet` with `modelTools()`. Nothing here defaults a tool on:
 * `opts.tools` absent is a plain one-shot completion, exactly as before. What this
 * file owns is the LOOP — the step budget (`MAX_STEPS`) and the failure when a model
 * spends it without answering (`StepBudgetError`).
 *
 * Every call returns its token counts. This function is the single choke point
 * where model, provider and usage are all in scope, so the ledger hook records
 * from HERE (./budget.ts, 0022/0029): the row is written after the call, with
 * whatever surface/principal the call site passed in, and call sites still
 * just take `.text`.
 */
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  APICallError,
  generateText,
  type LanguageModel,
  stepCountIs,
  streamText,
  type ToolSet,
} from "ai";

import { getPool, type Executor } from "../db/pool";
import type { AgentPrincipal } from "../mcp/tokens";

import { recordCall } from "./budget";
import { decryptKey } from "./keys";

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
 * different model in Settings — not a server fault. `StepBudgetError` joins them
 * for the same reason: a model that loops on its tools is a model the workspace
 * should stop using, not a bug on this server.
 */
export const isAiConfigError = (e: unknown): e is Error =>
  e instanceof NoModelKeyError ||
  e instanceof ModelUnavailableError ||
  e instanceof EmptyModelOutputError ||
  e instanceof StepBudgetError;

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

/**
 * One thing that happened to a tool during a call. `call` fires when the model
 * asks, `result` when the answer is back, `error` when the tool threw.
 *
 * This exists because a model that spends twenty seconds calling three tools
 * emits no text and no reasoning while it does it, and a UI with nothing to show
 * puts the user back in front of a hung-looking button — the exact failure the
 * streaming work was done to end. `detail` is a SHORT human sentence (the search
 * word, the IRI), never the tool's payload: the payload goes back to the model,
 * not to a progress line.
 */
export interface ToolActivity {
  name: string;
  phase: "call" | "result" | "error";
  detail?: string;
}

export type OnTool = (activity: ToolActivity) => void;

/**
 * How many model↔tool round trips one call may take before it is cut off.
 *
 * A step is one model turn: the first step is "read the prompt, maybe call
 * tools", and every tool result buys another. Six lets a model look three or
 * four things up and still write an answer. It is deliberately not generous — a
 * model that calls `search` twelve times has failed, and the cheapest way to see
 * that is to stop it and say so (`StepBudgetError`) rather than let it burn a
 * local GPU for ten minutes and answer from the twelfth truncated result.
 */
export const MAX_STEPS = 6;

/**
 * A call ran out of steps with the model still asking for tools. NOT a truncated
 * success: the answer it would have written does not exist, so this throws
 * rather than returning whatever text had accumulated.
 */
export class StepBudgetError extends Error {
  constructor(model: string, tools: readonly string[]) {
    super(
      `'${model}' used all ${String(MAX_STEPS)} tool steps without answering (it kept calling: ` +
        `${tools.join(", ")}). That is a model that cannot stop looking things up, not a hard ` +
        `question — pick a different model in Settings → Models, or ask something narrower.`,
    );
    this.name = "StepBudgetError";
  }
}

/*
 * MEASURED, 2026-08-05, against the five installed Ollama models on
 * http://localhost:11434/v1, through this exact code path (one NL→SPARQL prompt,
 * three tools, MAX_STEPS):
 *
 *   qwen2.5-coder:14b  0 tool calls. Answered from the index. Once it printed a
 *                      tool call as JSON *in its text* instead of calling it.
 *   deepseek-r1:14b    0 tool calls, 143s, answered from the index.
 *   glm4:9b            0 tool calls.
 *   qwen3.5:9b         0 tool calls.
 *   gemma4:e4b         1 tool call, then answered. The only well-behaved one.
 *
 * All five advertise a `tools` capability. Advertising is not doing. The two
 * models this workspace's tiers actually select (qwen2.5-coder fast, deepseek-r1
 * reasoning) are both in the zero column, so on THIS hardware the tools are
 * offered and largely ignored, and the route's own guards (withPrefixes,
 * unknownVocabulary) are still doing the work.
 *
 * One lever was found and NOT taken. Delivering the rendered prompt through the
 * SDK's `instructions` option (a system message) rather than `prompt` (a user
 * message) moved qwen3.5:9b from 0 tool calls to 7 — it then looped and hit
 * MAX_STEPS with empty text, which is exactly the `StepBudgetError` case, caught
 * live. It moved nothing else.
 * ponytail: not wired, on a 1-model-in-5 signal, because it would need a second
 * prompt-delivery shape (instructions + a separate user turn) that only applies
 * when tools are present, and neither selected model benefits. Upgrade path: add
 * a `userTurn` to `CallOptions` and send the rendered asset as `instructions` the
 * day a workspace selects a model that only tool-calls from the system slot.
 */

/** Tools and tool-progress for one call. Absent means no tools, as before. */
export interface CallOptions {
  /** From `modelTools()` — the subset the PROMPT declared, never a default here. */
  tools?: ToolSet;
  /** Streaming only: buffered calls have no watcher to report to. */
  onTool?: OnTool;
  /** Ledger attribution (0029): which run this call belongs to, e.g. "ask", "insights.suggest". */
  surface?: string;
  /** Ledger attribution (0029): who asked for the call. Null/absent writes an unattributed row. */
  principal?: AgentPrincipal | null;
}

/** The step-budget cut, as the SDK reports it: the loop stopped mid-tool-call. */
const outOfSteps = (finishReason: string, steps: number): boolean =>
  finishReason === "tool-calls" && steps >= MAX_STEPS;

/**
 * The three stream parts that are a tool step, reduced to one `ToolActivity`;
 * `null` for every other part. Split out of the stream loop because it is the
 * whole of the tool-reporting decision and the loop is a switch, not a place to
 * grow one.
 */
function toolActivityOf(part: { type: string }): ToolActivity | null {
  const p = part as {
    type: string;
    toolName?: string;
    input?: unknown;
    error?: unknown;
  };
  if (p.toolName === undefined) return null;
  if (p.type === "tool-call") {
    return { name: p.toolName, phase: "call", detail: toolDetail(p.input) };
  }
  if (p.type === "tool-result") return { name: p.toolName, phase: "result" };
  if (p.type === "tool-error") {
    return {
      name: p.toolName,
      phase: "error",
      detail: p.error instanceof Error ? p.error.message : String(p.error),
    };
  }
  return null;
}

/** `{ query: "refund" }` → `query: refund`, clipped. A progress line, not a payload. */
function toolDetail(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const entries = Object.entries(input).map(([k, v]) => `${k}: ${String(v)}`);
  if (entries.length === 0) return undefined;
  const joined = entries.join(", ");
  return joined.length > 120 ? `${joined.slice(0, 120)}…` : joined;
}

// Reasoning models (qwen3.5, deepseek-r1...) spend thousands of tokens
// thinking before they write the answer — 2000 was a Claude-era number that
// starved them mid-thought (finish_reason: "length", zero content). Local
// inference is free, so there's no cost argument for keeping it low.
const MAX_TOKENS = 8000;

// The SDK retries twice by default. Every failure this file can see is either a
// routing mistake or a model the workspace has to change, and none of them get
// better on the second attempt — a retried 404 is just a slower 404, and a
// retried call on a local 14B is minutes of wasted GPU. Retries stay off.
const MAX_RETRIES = 0;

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
// total deadline (`timeout: { totalMs }`) — there is one response and nothing
// to observe until it lands, so total duration is the only measure available.
// On the STREAMING path it is an IDLE deadline (`{ firstChunkMs, chunkMs }`):
// time-to-first-chunk, then the gap between chunks. A total deadline would be a
// lie when streaming, because a long answer is not a hang — a 90s reply that
// arrives token by token is working, while thirty seconds of silence is not,
// whether it happens at second 2 or second 200. The idle clock catches the real
// failure (the model stopped) and stops punishing the real success (the model
// is verbose).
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

function requireBaseUrl(route: Route): string {
  if (route.baseUrl === null) {
    throw new ModelUnavailableError(
      `Provider '${route.provider}' offers '${route.model}' but stored no base URL to call.`,
    );
  }
  return route.baseUrl;
}

/**
 * OUR routing decision expressed as an SDK model instance. This is the whole of
 * the provider split: Anthropic through its own provider, anything that stored a
 * base URL through the OpenAI-compatible one.
 *
 * `includeUsage` is not decoration. On Ollama's `/v1` endpoint a streamed reply
 * carries usage ONLY when `stream_options: {include_usage: true}` is sent, in a
 * final chunk whose `choices` is empty. Without it the ledger silently records
 * zero tokens for every streamed call — learned the hard way, and the reason
 * this flag has a test of its own.
 */
function modelFor(route: Route): LanguageModel {
  if (route.provider === "Anthropic") {
    // The env override self-hosters get (.SPEC.md §7); the provider row still
    // has to be connected, because the tier's model comes from its catalogue.
    const env = process.env.ANTHROPIC_API_KEY;
    const apiKey = env !== undefined && env !== "" ? env : route.apiKey;
    if (apiKey === undefined) throw new NoModelKeyError();
    return createAnthropic({ apiKey })(route.model);
  }
  return createOpenAICompatible({
    name: route.provider,
    baseURL: requireBaseUrl(route).replace(/\/$/, ""),
    // Bearer only when a key exists. Keyless is legitimate — see keys.ts.
    apiKey: route.apiKey,
    includeUsage: true,
  })(route.model);
}

/**
 * Every failure the transport can raise, turned into the error family every
 * call site already catches. Nothing from inside an SDK call is a server bug we
 * want as a 500: it is a refused request, a stalled model, or a provider
 * answering a shape nobody can read — all three are "change a setting", which
 * is what `ModelUnavailableError` means.
 */
function asRouteFailure(route: Route, e: unknown, stalled: () => Error): Error {
  if (isAiConfigError(e)) return e;
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
    return stalled();
  }
  if (APICallError.isInstance(e)) {
    return new ModelUnavailableError(
      `${route.provider} answered ${String(e.statusCode ?? 0)} for '${route.model}' at ` +
        `${e.url}: ${e.responseBody ?? e.message}`,
    );
  }
  return new ModelUnavailableError(
    `${route.provider} could not answer for '${route.model}': ${
      e instanceof Error ? e.message : String(e)
    }`,
  );
}

/** The buffered path's deadline is total, so its message talks about waiting. */
function bufferedStall(route: Route, timeoutMs: number, startedAt: number): Error {
  const elapsedSecs = ((Date.now() - startedAt) / 1000).toFixed(1);
  return new ModelUnavailableError(
    `${route.provider} did not answer for '${route.model}' within ${String(timeoutMs)}ms ` +
      `(waited ${elapsedSecs}s) — that's a generous default, so this model is genuinely stuck, ` +
      `not just thinking. A likely cause on Ollama is the model loading at a large configured ` +
      `context (OLLAMA_CONTEXT_LENGTH) — that can spend tens of GB of RAM and drop throughput ` +
      `to a fraction of a token/sec. Lower OLLAMA_CONTEXT_LENGTH, or raise AI_TIMEOUT_MS.`,
  );
}

/** The streaming path's deadline is idle, so its message says so. */
function streamingStall(route: Route, timeoutMs: number): Error {
  return new ModelUnavailableError(
    `${route.provider} sent nothing for '${route.model}' for ${String(timeoutMs)}ms. ` +
      `While streaming, AI_TIMEOUT_MS is an IDLE budget, not a total one — a long ` +
      `answer is fine, silence is not. A likely cause on Ollama is the model loading ` +
      `at a large configured context (OLLAMA_CONTEXT_LENGTH). Lower it, or raise ` +
      `AI_TIMEOUT_MS.`,
  );
}

async function generateOnce(
  route: Route,
  prompt: string,
  opts: CallOptions,
): Promise<Completion> {
  const timeoutMs = aiTimeoutMs();
  const startedAt = Date.now();
  try {
    const { text, usage, steps, finishReason } = await generateText({
      model: modelFor(route),
      prompt,
      maxOutputTokens: MAX_TOKENS,
      maxRetries: MAX_RETRIES,
      timeout: { totalMs: timeoutMs },
      ...(opts.tools === undefined
        ? {}
        : { tools: opts.tools, stopWhen: stepCountIs(MAX_STEPS) }),
    });
    if (outOfSteps(finishReason, steps.length)) {
      throw new StepBudgetError(
        route.model,
        steps.flatMap((s) => s.toolCalls.map((c) => c.toolName)),
      );
    }
    if (text === "") {
      throw new ModelUnavailableError(
        `${route.provider} answered without a message for '${route.model}'.`,
      );
    }
    return {
      text,
      model: route.model,
      provider: route.provider,
      inputTokens: usage.inputTokens ?? 0,
      outputTokens: usage.outputTokens ?? 0,
    };
  } catch (e) {
    throw asRouteFailure(route, e, () => bufferedStall(route, timeoutMs, startedAt));
  }
}

/** What one drained stream added up to — `streamOnce` turns it into an answer or a
 *  named failure, and every field here is something only the stream can say. */
interface Drained {
  text: string;
  failure: unknown;
  aborted: boolean;
  /** Every tool the model asked for, in order — the `StepBudgetError` message. */
  called: string[];
  /** `finish-step` count: one per model↔tool round trip. */
  steps: number;
  finishReason: string;
}

/**
 * Reads the stream to the end, forwarding text, reasoning and tool steps as they
 * arrive. Kept out of `streamOnce` because it is a part switch and switches grow:
 * every new part type the SDK ships is a branch that belongs here, not in the
 * function that owns the timeout and the failure taxonomy.
 */
async function drain(
  stream: AsyncIterable<{ type: string }>,
  onChunk: OnChunk,
  onTool: OnTool | undefined,
): Promise<Drained> {
  const out: Drained = {
    text: "",
    failure: undefined,
    aborted: false,
    called: [],
    steps: 0,
    finishReason: "",
  };
  for await (const raw of stream) {
    const part = raw as {
      type: string;
      text: string;
      error: unknown;
      finishReason: string;
    };
    const activity = toolActivityOf(part);
    if (activity !== null) {
      if (activity.phase === "call") out.called.push(activity.name);
      onTool?.(activity);
    } else if (part.type === "text-delta") {
      out.text += part.text;
      onChunk({ kind: "text", text: part.text });
    } else if (part.type === "reasoning-delta") {
      onChunk({ kind: "reasoning", text: part.text });
    } else if (part.type === "finish-step") {
      out.steps += 1;
    } else if (part.type === "finish") {
      out.finishReason = part.finishReason;
    } else if (part.type === "error") {
      out.failure = part.error;
    } else if (part.type === "abort") {
      out.aborted = true;
    }
  }
  return out;
}

/**
 * The streamed path. `stream` carries text and reasoning as distinct part
 * types on BOTH providers — Anthropic's thinking deltas and Ollama's
 * `delta.reasoning` (DeepSeek spells it `reasoning_content`; the OpenAI-compatible
 * provider reads both) — so the separation `StreamChunk` promises is the
 * transport's own, not something reconstructed here.
 */
async function streamOnce(
  route: Route,
  prompt: string,
  onChunk: OnChunk,
  opts: CallOptions,
): Promise<Completion> {
  const timeoutMs = aiTimeoutMs();
  const stalled = (): Error => streamingStall(route, timeoutMs);
  try {
    const result = streamText({
      model: modelFor(route),
      prompt,
      maxOutputTokens: MAX_TOKENS,
      maxRetries: MAX_RETRIES,
      timeout: { firstChunkMs: timeoutMs, chunkMs: timeoutMs },
      ...(opts.tools === undefined
        ? {}
        : { tools: opts.tools, stopWhen: stepCountIs(MAX_STEPS) }),
      // The default handler prints to the console; every error here is either
      // re-thrown below or already a named failure, so the print is noise.
      onError: () => undefined,
    });
    const { text, failure, aborted, called, steps, finishReason } = await drain(
      result.stream,
      onChunk,
      opts.onTool,
    );
    // An idle abort ends the stream cleanly rather than throwing, so it has to
    // be re-checked here — a half-written answer is a failure, not a short one.
    if (aborted) throw stalled();
    if (failure !== undefined) throw asRouteFailure(route, failure, stalled);
    if (outOfSteps(finishReason, steps)) throw new StepBudgetError(route.model, called);
    // Reasoning-only output (a model that spent its whole ceiling thinking)
    // lands here, which is exactly what EmptyModelOutputError describes.
    if (text === "") throw new EmptyModelOutputError();
    const usage = await result.usage;
    return {
      text,
      model: route.model,
      provider: route.provider,
      inputTokens: usage.inputTokens ?? 0,
      outputTokens: usage.outputTokens ?? 0,
    };
  } catch (e) {
    throw asRouteFailure(route, e, stalled);
  }
}

/**
 * Everything both paths owe the workspace regardless of transport: the tier
 * check, the route, the call itself, and the ledger row — attributed with
 * whatever `opts.surface`/`opts.principal` the call site passed in.
 */
async function routed(
  tier: Tier,
  x: Executor,
  call: (route: Route) => Promise<Completion>,
  opts: CallOptions = {},
): Promise<Completion> {
  if (tier === "none") {
    throw new ModelUnavailableError(
      "This prompt declares tier 'none' — it is not written to be sent to a model.",
    );
  }
  const route = await resolveRoute(tier, x);
  const done = await call(route);
  await recordCall(
    {
      provider: done.provider,
      model: done.model,
      tier,
      inputTokens: done.inputTokens,
      outputTokens: done.outputTokens,
      surface: opts.surface ?? null,
      principal: opts.principal ?? null,
    },
    x,
  );
  return done;
}

/**
 * One prompt in, text plus usage out. Throws NoModelKeyError in the degraded
 * state (no provider connected), ModelUnavailableError when a connected
 * provider cannot serve the tier.
 */
export async function complete(
  tier: Tier,
  prompt: string,
  x: Executor = getPool(),
  opts: CallOptions = {},
): Promise<Completion> {
  return routed(tier, x, (route) => generateOnce(route, prompt, opts), opts);
}

/**
 * `complete()` with the reply handed over as it arrives. Same routing, same
 * ledger row, same error family — the only differences are that `onChunk`
 * fires per increment and that AI_TIMEOUT_MS becomes an idle budget (see
 * `aiTimeoutMs`).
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
  opts: CallOptions = {},
): Promise<Completion> {
  return routed(tier, x, (route) => streamOnce(route, prompt, onChunk, opts), opts);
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
