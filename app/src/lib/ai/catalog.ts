/**
 * Live probes + model catalogues for every provider the Settings screen can
 * test (elicitation 2026-08-01): Anthropic via its SDK, OpenAI via its models
 * endpoint, and any base-URL provider (Ollama, gateways) via the
 * OpenAI-compatible `GET {baseUrl}/models` — for Ollama that lists the models
 * INSTALLED on that machine, not a remote catalogue. Providers with neither a
 * wired probe nor a base URL stay `not-wired`, an honest non-result.
 */
import Anthropic from "@anthropic-ai/sdk";

export interface ProbeOutcome {
  status: "connected" | "rejected" | "unreachable" | "not-wired";
  detail: string;
  latencyMs?: number;
  /** Empty unless the probe connected and the provider listed its models. */
  models: readonly string[];
  /**
   * Model name → billions of parameters, keyed off Ollama's native
   * `GET /api/tags` (`details.parameter_size`, e.g. `"14.8B"`) — a
   * measurement the OpenAI-compatible `/models` list this file otherwise
   * uses does not carry.
   * Absent for every model this couldn't be measured for: a hosted provider
   * reports no such thing, and a base-URL provider that isn't Ollama just
   * won't answer `/api/tags`. Model floor guidance (Settings → Models) reads
   * this and stays silent when it's empty, rather than guess from a name.
   */
  parameterSizesB: Readonly<Record<string, number>>;
}

const OPENAI_MODELS_URL = "https://api.openai.com/v1/models";

/**
 * Below this, the evidence (2026-08-01 tool-calling eval) is that a model
 * stops reliably calling tools at all — grounding silently degrades, it
 * doesn't error. The recommended floor is "~35B or better"; this constant
 * sits a margin below that (30B) so a model close to the floor (e.g. a
 * capable ~32B local model) never gets flagged wrongly. A note that fires on
 * a capable model is worse than no note — see catalog.test.ts.
 */
export const FLOOR_PARAMS_B = 30;

export function isBelowFloor(paramsB: number): boolean {
  return paramsB < FLOOR_PARAMS_B;
}

/**
 * Parses Ollama's `details.parameter_size` (`"14.8B"`, `"670M"`). Returns
 * undefined for anything unrecognised rather than guess — an unparsed size
 * must stay silent, not misreport.
 */
export function parseParameterSizeB(raw: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?)\s*([bBmM])$/.exec(raw.trim());
  if (match === null) return undefined;
  const n = Number.parseFloat(match[1]);
  return match[2].toLowerCase() === "m" ? n / 1000 : n;
}

interface OllamaTagsResponse {
  models?: { name?: unknown; details?: { parameter_size?: unknown } }[];
}

/**
 * Best-effort second probe against Ollama's native `/api/tags`, tried at the
 * connected base URL's origin. Never throws and never affects `status`: a
 * gateway that isn't Ollama 404s or answers a shape that doesn't match, and
 * this just returns `{}` — silence, not a guess.
 */
async function probeOllamaParameterSizes(
  baseUrl: string,
): Promise<Record<string, number>> {
  try {
    const tagsUrl = new URL("/api/tags", baseUrl).toString();
    const res = await fetch(tagsUrl);
    if (!res.ok) return {};
    const body = (await res.json()) as OllamaTagsResponse;
    const sizes: Record<string, number> = {};
    for (const m of body.models ?? []) {
      if (typeof m.name !== "string") continue;
      const raw = m.details?.parameter_size;
      if (typeof raw !== "string") continue;
      const parsed = parseParameterSizeB(raw);
      if (parsed !== undefined) sizes[m.name] = parsed;
    }
    return sizes;
  } catch {
    return {};
  }
}

async function probeAnthropic(apiKey: string): Promise<ProbeOutcome> {
  const client = new Anthropic({ apiKey });
  const started = Date.now();
  try {
    const page = await client.models.list({ limit: 100 });
    return {
      status: "connected",
      detail: "Anthropic accepted the key.",
      latencyMs: Date.now() - started,
      models: page.data.map((m) => m.id),
      parameterSizesB: {},
    };
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      return {
        status: "rejected",
        detail: "Anthropic rejected the key (401) — paste a current one.",
        models: [],
        parameterSizesB: {},
      };
    }
    return {
      status: "unreachable",
      detail: `Could not reach Anthropic: ${err instanceof Error ? err.message : "unknown error"}.`,
      models: [],
      parameterSizesB: {},
    };
  }
}

/**
 * OpenAI and every OpenAI-compatible endpoint answer `{ data: [{ id }] }`.
 * `tagsBaseUrl`, when given, is tried as an Ollama-native `/api/tags` origin
 * once the compatible probe connects — see `probeOllamaParameterSizes`.
 */
async function probeOpenAiCompatible(
  name: string,
  url: string,
  apiKey?: string,
  tagsBaseUrl?: string,
): Promise<ProbeOutcome> {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      headers: apiKey === undefined ? {} : { authorization: `Bearer ${apiKey}` },
    });
    if (res.status === 401 || res.status === 403) {
      return {
        status: "rejected",
        detail: `${name} rejected the key (${String(res.status)}) — paste a current one.`,
        models: [],
        parameterSizesB: {},
      };
    }
    if (!res.ok) {
      return {
        status: "unreachable",
        detail: `${name} answered ${String(res.status)} at ${url}.`,
        models: [],
        parameterSizesB: {},
      };
    }
    const body = (await res.json()) as { data?: { id?: unknown }[] };
    const models = (body.data ?? [])
      .map((m) => m.id)
      .filter((id): id is string => typeof id === "string");
    const parameterSizesB =
      tagsBaseUrl === undefined ? {} : await probeOllamaParameterSizes(tagsBaseUrl);
    return {
      status: "connected",
      detail: `${name} answered with ${String(models.length)} models.`,
      latencyMs: Date.now() - started,
      models,
      parameterSizesB,
    };
  } catch (err) {
    return {
      status: "unreachable",
      detail: `Could not reach ${name} at ${url}: ${err instanceof Error ? err.message : "unknown error"}.`,
      models: [],
      parameterSizesB: {},
    };
  }
}

/**
 * One probe for every provider. `baseUrl` is the caller's override or the
 * stored one; a provider with neither a wired probe nor a base URL cannot be
 * tested and answers `not-wired`.
 */
export async function probeProvider(
  provider: string,
  opts: { apiKey?: string; baseUrl?: string },
): Promise<ProbeOutcome> {
  if (provider === "Anthropic") {
    if (opts.apiKey === undefined) {
      return {
        status: "rejected",
        detail: "Anthropic needs an API key.",
        models: [],
        parameterSizesB: {},
      };
    }
    return probeAnthropic(opts.apiKey);
  }
  if (provider === "OpenAI") {
    if (opts.apiKey === undefined) {
      return {
        status: "rejected",
        detail: "OpenAI needs an API key.",
        models: [],
        parameterSizesB: {},
      };
    }
    return probeOpenAiCompatible(provider, OPENAI_MODELS_URL, opts.apiKey);
  }
  if (opts.baseUrl !== undefined) {
    // ponytail: assumes the OpenAI-compatible path shape — `{base}/models`.
    // Ollama's /v1 base and the gateways all speak it; a provider that does
    // not earns its own branch here.
    return probeOpenAiCompatible(
      provider,
      `${opts.baseUrl.replace(/\/$/, "")}/models`,
      opts.apiKey,
      opts.baseUrl,
    );
  }
  return {
    status: "not-wired",
    detail: `Weave cannot test ${provider} live yet — Add provider still saves the key untested.`,
    models: [],
    parameterSizesB: {},
  };
}
