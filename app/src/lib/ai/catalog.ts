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
}

const OPENAI_MODELS_URL = "https://api.openai.com/v1/models";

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
    };
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      return {
        status: "rejected",
        detail: "Anthropic rejected the key (401) — paste a current one.",
        models: [],
      };
    }
    return {
      status: "unreachable",
      detail: `Could not reach Anthropic: ${err instanceof Error ? err.message : "unknown error"}.`,
      models: [],
    };
  }
}

/** OpenAI and every OpenAI-compatible endpoint answer `{ data: [{ id }] }`. */
async function probeOpenAiCompatible(
  name: string,
  url: string,
  apiKey?: string,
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
      };
    }
    if (!res.ok) {
      return {
        status: "unreachable",
        detail: `${name} answered ${String(res.status)} at ${url}.`,
        models: [],
      };
    }
    const body = (await res.json()) as { data?: { id?: unknown }[] };
    const models = (body.data ?? [])
      .map((m) => m.id)
      .filter((id): id is string => typeof id === "string");
    return {
      status: "connected",
      detail: `${name} answered with ${String(models.length)} models.`,
      latencyMs: Date.now() - started,
      models,
    };
  } catch (err) {
    return {
      status: "unreachable",
      detail: `Could not reach ${name} at ${url}: ${err instanceof Error ? err.message : "unknown error"}.`,
      models: [],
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
      return { status: "rejected", detail: "Anthropic needs an API key.", models: [] };
    }
    return probeAnthropic(opts.apiKey);
  }
  if (provider === "OpenAI") {
    if (opts.apiKey === undefined) {
      return { status: "rejected", detail: "OpenAI needs an API key.", models: [] };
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
    );
  }
  return {
    status: "not-wired",
    detail: `Weave cannot test ${provider} live yet — Add provider still saves the key untested.`,
    models: [],
  };
}
