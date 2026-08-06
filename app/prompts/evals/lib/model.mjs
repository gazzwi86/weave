/**
 * Model calls for the eval harness, routed the same way src/lib/ai/complete.ts
 * routes the app: a prompt (or a judge dimension) names a model, the workspace
 * DB says which CONNECTED provider catalogues it, Anthropic goes through its
 * SDK and anything with a base_url (Ollama, gateways) goes through the same
 * OpenAI-compatible POST {baseUrl}/chat/completions completion.ts uses.
 *
 * Seam: complete.ts is TypeScript inside the Next build; this harness runs
 * under plain `node prompts/evals/harness.mjs` outside it, so importing it
 * directly isn't an option without giving the harness a build step. Instead
 * this file duplicates complete.ts's ROUTE_SQL (kept literally in sync — see
 * TIER_SQL below) and its two completion paths. What's NOT duplicated:
 * keys.ts's decryptKey/BETTER_AUTH_SECRET machinery. Evals stay BYO-key for
 * Anthropic (ANTHROPIC_API_KEY from env only, never the DB-stored encrypted
 * key, same stance the original harness took) — decrypting production key
 * material here would be a bigger, riskier duplication for a harness that has
 * no business touching it. A keyed base_url provider (OpenAI, a gateway)
 * connected with only a DB-stored key and no env override gets a real 401
 * from the endpoint: an honest ModelUnavailableError, not a bug. Keyless
 * base_url providers (Ollama) need no key at all.
 *
 * DATABASE_URL absent (CI has no compose stack, no seeded ai_provider row)
 * falls back to the pre-existing contract unchanged: eval_model/spec.model is
 * a literal Anthropic model id, called straight with ANTHROPIC_API_KEY. That
 * keeps CI's current Anthropic-only run exactly as it was; DB-driven,
 * provider-agnostic routing is what a workspace with a running stack gets.
 */
import Anthropic from "@anthropic-ai/sdk";
import pg from "pg";

let pool;
function getPool() {
  if (pool === undefined) {
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    // A suite spends hours in the model, not in the database (routes are
    // resolved once, below), so its pooled connections sit idle long enough for
    // a dev Postgres to hang up on them. pg raises that as an 'error' event on
    // the pool, and an unhandled one kills the process: a two-hour run then
    // dies at suite eight and throws away everything it measured. Swallowing it
    // is safe because the next query re-dials, and a real query failure still
    // rejects at its own call site.
    pool.on("error", () => {});
  }
  return pool;
}

// A stored base_url is the APP's view of the network — the app runs inside
// the compose stack, so `host.docker.internal` is how it reaches an Ollama on
// the developer's machine. This harness runs as a plain `node` process on the
// host, never inside that network, so the one address a containerised app
// needs and a host process can't use gets translated back to localhost.
const hostBaseUrl = (url) =>
  url == null ? url : url.replace("host.docker.internal", "localhost");

export class NoProviderConnectedError extends Error {
  constructor() {
    super("evals: no AI provider is connected — connect one in Settings → Models.");
    this.name = "NoProviderConnectedError";
  }
}

export class ModelUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = "ModelUnavailableError";
  }
}

// Mirrors src/lib/ai/complete.ts ROUTE_SQL exactly — same LEFT JOIN, same
// "selected but nobody offers it" vs "nothing connected" distinction.
const TIER_SQL = `
  SELECT t.selected AS model, p.name AS provider, p.base_url,
         (SELECT count(*)::int FROM ai_provider WHERE status = 'connected') AS connected
  FROM model_tier t
  LEFT JOIN provider_model m ON m.model = t.selected
  LEFT JOIN ai_provider p ON p.name = m.provider AND p.status = 'connected'
  WHERE t.tier = $1
  ORDER BY p.name NULLS LAST
  LIMIT 1`;

// A pinned model (eval_model, or a judge's spec.model) is honoured only when
// a connected provider actually catalogues it — same provider_model join as
// above, keyed on the model instead of the tier.
const PIN_SQL = `
  SELECT p.name AS provider, p.base_url
  FROM provider_model m
  JOIN ai_provider p ON p.name = m.provider AND p.status = 'connected'
  WHERE m.model = $1
  ORDER BY p.name
  LIMIT 1`;

/**
 * Resolves a model + provider to call. `pinnedModel` wins when a connected
 * provider offers it, so a pin (`eval_model`, or a judge's fixed model) stays
 * honourable on a workspace that has it — reproducibility survives whenever
 * it can. Otherwise falls back to whatever the workspace has selected for
 * `tier`, the exact resolution complete.ts uses, so the suite grades whatever
 * is actually connected instead of refusing to run. `tier` is `undefined` for
 * judge dimensions, which have no tier of their own — a judge either gets its
 * pin or does not resolve at all.
 */
// One route per (tier, pin) per run. The workspace's model selection cannot
// change mid-run, and a full suite otherwise re-asks the database twice per
// case: a two-hour run then dies on any single connection blip in a shared dev
// stack, having thrown away everything it measured.
const routes = new Map();

export async function resolveRoute(tier, pinnedModel) {
  const key = `${tier}|${pinnedModel}`;
  if (!routes.has(key)) {
    // A rejection is dropped rather than remembered. NoProviderConnectedError is
    // a legitimate verdict (it is how a judge abstains), but a dropped
    // connection is not, and caching one would turn a single blip into a run
    // that fails everything after it.
    routes.set(
      key,
      resolveRouteUncached(tier, pinnedModel).catch((error) => {
        routes.delete(key);
        throw error;
      }),
    );
  }
  return routes.get(key);
}

async function resolveRouteUncached(tier, pinnedModel) {
  if (!process.env.DATABASE_URL) {
    if (pinnedModel === undefined || pinnedModel === "none")
      throw new NoProviderConnectedError();
    return { model: pinnedModel, provider: "Anthropic", baseUrl: null };
  }
  const db = getPool();
  if (pinnedModel !== undefined && pinnedModel !== "none") {
    const { rows } = await db.query(PIN_SQL, [pinnedModel]);
    if (rows[0]) {
      return {
        model: pinnedModel,
        provider: rows[0].provider,
        baseUrl: hostBaseUrl(rows[0].base_url),
      };
    }
  }
  if (tier === "none" || tier === undefined) throw new NoProviderConnectedError();
  const { rows } = await db.query(TIER_SQL, [tier]);
  const row = rows[0];
  if (!row || row.connected === 0) throw new NoProviderConnectedError();
  if (row.model === null) {
    throw new ModelUnavailableError(
      `evals: no model is selected for the '${tier}' tier.`,
    );
  }
  if (row.provider === null) {
    throw new ModelUnavailableError(
      `evals: no connected provider offers '${row.model}' (the '${tier}' tier).`,
    );
  }
  return { model: row.model, provider: row.provider, baseUrl: hostBaseUrl(row.base_url) };
}

async function completeAnthropic(route, prompt) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new ModelUnavailableError(
      `evals: '${route.model}' routes to Anthropic but ANTHROPIC_API_KEY is not set ` +
        `(evals are BYO-key, never the DB-stored key).`,
    );
  }
  const client = new Anthropic({ apiKey });
  const response = await client.messages.create({
    model: route.model,
    max_tokens: 2000,
    messages: [{ role: "user", content: prompt }],
  });
  return response.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");
}

/** Ollama, OpenAI and the gateways all answer this shape (idiom from complete.ts). */
async function completeOpenAiCompatible(route, prompt) {
  if (!route.baseUrl) {
    throw new ModelUnavailableError(
      `evals: provider '${route.provider}' offers '${route.model}' but stored no base URL.`,
    );
  }
  const url = `${route.baseUrl.replace(/\/$/, "")}/chat/completions`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: route.model,
      max_tokens: 2000,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new ModelUnavailableError(
      `evals: ${route.provider} answered ${res.status} for '${route.model}' at ${url}: ${detail}`,
    );
  }
  const body = await res.json();
  const text = body.choices?.[0]?.message?.content;
  if (typeof text !== "string") {
    throw new ModelUnavailableError(
      `evals: ${route.provider} answered without a message for '${route.model}'.`,
    );
  }
  return text;
}

/**
 * Resolve `tier`/`pinnedModel` and call whichever provider serves it. Throws
 * NoProviderConnectedError or ModelUnavailableError — callers that want an
 * abstain instead of a hard failure (judge.mjs) catch those explicitly.
 */
export async function complete(tier, pinnedModel, prompt) {
  const route = await resolveRoute(tier, pinnedModel);
  return route.provider === "Anthropic"
    ? completeAnthropic(route, prompt)
    : completeOpenAiCompatible(route, prompt);
}

/**
 * Mirrors src/lib/ai/complete.ts MAX_STEPS. Six model turns: the first reads
 * the prompt, and every tool result buys another. The app cuts a call off here
 * (`StepBudgetError`), so a case graded over a longer loop would grade a call
 * production would have refused.
 */
export const MAX_STEPS = 6;

/**
 * The agentic loop, for a prompt that declares `tools:`.
 *
 * Provider-agnostic in the same way `complete` is: the route decides whether
 * this speaks Anthropic's tool blocks or the OpenAI-compatible `tool_calls`
 * shape Ollama and the gateways answer. That matters for cost, not just tidiness
 * — `lib/session.mjs`'s mcp.tools driver is hardcoded to Anthropic and gated
 * behind three env vars for exactly that reason, and NOTHING here may reuse it:
 * a prompt case grading against a locally connected Ollama must reach Ollama.
 *
 * Returns the transcript the tool checks grade: every call the model made, in
 * order, with the arguments it sent, plus the text it finally wrote.
 */
export async function completeWithTools(tier, pinnedModel, prompt, tools) {
  const route = await resolveRoute(tier, pinnedModel);
  const loop = route.provider === "Anthropic" ? anthropicToolLoop : openAiToolLoop;
  return loop(route, prompt, tools);
}

async function anthropicToolLoop(route, prompt, tools) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new ModelUnavailableError(
      `evals: '${route.model}' routes to Anthropic but ANTHROPIC_API_KEY is not set ` +
        `(evals are BYO-key, never the DB-stored key).`,
    );
  }
  const client = new Anthropic({ apiKey });
  const messages = [{ role: "user", content: prompt }];
  const calls = [];
  let finalText = "";
  for (let step = 0; step < MAX_STEPS; step += 1) {
    const response = await client.messages.create({
      model: route.model,
      max_tokens: 2000,
      tools: Object.entries(tools).map(([name, tool]) => ({
        name,
        description: tool.description,
        input_schema: tool.jsonSchema,
      })),
      messages,
    });
    finalText = response.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("");
    const asked = response.content.filter((block) => block.type === "tool_use");
    if (asked.length === 0) return { calls, finalText, outOfSteps: false };
    messages.push({ role: "assistant", content: response.content });
    const results = [];
    for (const call of asked) {
      const result = await runOne(tools, call.name, call.input);
      calls.push({ name: call.name, args: call.input, result });
      results.push({ type: "tool_result", tool_use_id: call.id, content: result });
    }
    messages.push({ role: "user", content: results });
  }
  return { calls, finalText, outOfSteps: true };
}

async function openAiToolLoop(route, prompt, tools) {
  if (!route.baseUrl) {
    throw new ModelUnavailableError(
      `evals: provider '${route.provider}' offers '${route.model}' but stored no base URL.`,
    );
  }
  const url = `${route.baseUrl.replace(/\/$/, "")}/chat/completions`;
  const messages = [{ role: "user", content: prompt }];
  const calls = [];
  for (let step = 0; step < MAX_STEPS; step += 1) {
    const message = await chatOnce(route, url, messages, tools);
    const asked = message.tool_calls ?? [];
    if (asked.length === 0) {
      return { calls, finalText: message.content ?? "", outOfSteps: false };
    }
    messages.push(message);
    for (const call of asked) {
      const args = parseArgs(call.function.arguments);
      const result =
        args === null
          ? `Invalid arguments for '${call.function.name}': not JSON.`
          : await runOne(tools, call.function.name, args);
      calls.push({ name: call.function.name, args, result });
      messages.push({ role: "tool", tool_call_id: call.id, content: result });
    }
  }
  return { calls, finalText: "", outOfSteps: true };
}

/** One OpenAI-compatible turn, tools attached. Returns the assistant message. */
async function chatOnce(route, url, messages, tools) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: route.model,
      max_tokens: 2000,
      messages,
      tools: Object.entries(tools).map(([name, tool]) => ({
        type: "function",
        function: { name, description: tool.description, parameters: tool.jsonSchema },
      })),
    }),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new ModelUnavailableError(
      `evals: ${route.provider} answered ${res.status} for '${route.model}' at ${url}: ${detail}`,
    );
  }
  const message = (await res.json()).choices?.[0]?.message;
  if (message === undefined) {
    throw new ModelUnavailableError(
      `evals: ${route.provider} answered without a message for '${route.model}'.`,
    );
  }
  return message;
}

/**
 * A model that emits unparseable JSON for its arguments has fabricated a call,
 * which is a finding, not a crash. `null` records it so `tool_args_valid` grades
 * it as the failure it is.
 */
function parseArgs(raw) {
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return null;
  }
}

/** A call to a tool the prompt never declared is an answer the model can read. */
async function runOne(tools, name, args) {
  const tool = tools[name];
  if (tool === undefined) return `No such tool: '${name}'.`;
  return tool.execute(args ?? {});
}

/*
 * Payload extraction, mirrored comment-for-comment from src/lib/ai/complete.ts.
 *
 * It used to strip only a fence wrapping the WHOLE output, which the app stopped
 * doing: local models wrap the answer in a preamble, a postscript, or a <think>
 * block, and a tool-capable one often prints a tool call as a JSON fence before
 * the real answer. Grading the raw reply while production grades the first fence
 * of the reasoning-stripped reply is an eval measuring a pipeline that does not
 * exist. Parity is pinned by a shared vector list in
 * src/lib/prompts/evals-harness.test.ts.
 */
const CLOSED_THINK_RE = /<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi;
const OPEN_THINK_RE = /<think(?:ing)?>[\s\S]*$/gi;

const stripReasoning = (text) =>
  text.replace(CLOSED_THINK_RE, "").replace(OPEN_THINK_RE, "").trim();

// Anywhere in the string, not just at position 0. Hand-scanned rather than one
// regex, for the backtracking reason the app's copy gives.
function firstFence(text) {
  const start = text.indexOf("```");
  if (start === -1) return null;
  let contentStart = start + 3;
  const nextNewline = text.indexOf("\n", contentStart);
  if (nextNewline !== -1 && /^\w*$/.test(text.slice(contentStart, nextNewline))) {
    contentStart = nextNewline + 1;
  }
  const end = text.indexOf("```", contentStart);
  return end === -1 ? null : text.slice(contentStart, end).trim();
}

/** The first balanced `{...}` substring, for JSON callers with no fence at all. */
function firstBalancedBraces(text) {
  const start = text.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === "{") depth += 1;
    else if (text[i] === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/** The payload: whatever is inside the first fence, else the whole stripped reply. */
export function unfence(text) {
  const stripped = stripReasoning(text);
  return firstFence(stripped) ?? stripped;
}

/**
 * The same, for JSON callers: with no fence, fall back to the first balanced
 * `{...}` rather than handing raw prose to JSON.parse. SPARQL callers must not
 * get this heuristic, because a `{` is meaningless there.
 */
export function unfenceJson(text) {
  const stripped = stripReasoning(text);
  return firstFence(stripped) ?? firstBalancedBraces(stripped) ?? stripped;
}
