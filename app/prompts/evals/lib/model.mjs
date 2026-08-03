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
  pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL });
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
export async function resolveRoute(tier, pinnedModel) {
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

/** Strip a single wrapping code fence, tolerating a language tag. */
export function unfence(text) {
  const match = /^```[a-z]*\n([\s\S]*?)\n```\s*$/.exec(text.trim());
  return match ? match[1] : text.trim();
}
