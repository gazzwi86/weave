/**
 * The one place a model gets called for single-shot prompts (extraction,
 * NL→SPARQL, distillation). Interviews use the Agent SDK on the worker instead.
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
 * where model, provider and usage are all in scope, so the later cost/budget
 * hook records from HERE — ponytail: call sites take `.text` and will not need
 * touching when `ai_usage` writing lands.
 */
import Anthropic from "@anthropic-ai/sdk";

import { getPool, type Executor } from "../db/pool";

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

export interface Completion {
  text: string;
  /** The model actually called, for provenance. */
  model: string;
  provider: string;
  inputTokens: number;
  outputTokens: number;
}

const MAX_TOKENS = 2000;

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

async function resolveRoute(tier: Tier, x: Executor): Promise<Route> {
  if (tier === "none") {
    throw new ModelUnavailableError(
      "This prompt declares tier 'none' — it is not written to be sent to a model.",
    );
  }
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
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(route.apiKey === undefined ? {} : { authorization: `Bearer ${route.apiKey}` }),
    },
    body: JSON.stringify({
      model: route.model,
      max_tokens: MAX_TOKENS,
      messages: [{ role: "user", content: prompt }],
    }),
  });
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
 * One prompt in, text plus usage out. Throws NoModelKeyError in the degraded
 * state (no provider connected) and ModelUnavailableError when a connected
 * provider cannot serve the tier.
 */
export async function complete(
  tier: Tier,
  prompt: string,
  x: Executor = getPool(),
): Promise<Completion> {
  const route = await resolveRoute(tier, x);
  if (route.provider === "Anthropic") return completeAnthropic(route, prompt);
  if (route.baseUrl === null) {
    throw new ModelUnavailableError(
      `Provider '${route.provider}' offers '${route.model}' but stored no base URL to call.`,
    );
  }
  return completeOpenAiCompatible(route, route.baseUrl, prompt);
}

/** Model output sometimes arrives fenced; the payload is what's inside. */
export function unfence(text: string): string {
  const t = text.trim();
  return t.startsWith("```")
    ? t
        .replace(/^```\w*\n/, "")
        .replace(/\n?```$/, "")
        .trim()
    : t;
}
