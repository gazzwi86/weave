/**
 * The one place a model gets called for single-shot prompts (extraction,
 * NL→SPARQL, distillation). Interviews use the Agent SDK on the worker instead —
 * this thin wrapper is deliberately not an abstraction over providers; BYO-key is
 * Anthropic-default (§7) and a second provider earns a rethink, not a parameter.
 */
import Anthropic from "@anthropic-ai/sdk";

import { getAnthropicKey } from "./keys";

export class NoModelKeyError extends Error {
  constructor() {
    super("No model key is connected — AI surfaces are paused (connect a key).");
    this.name = "NoModelKeyError";
  }
}

/** One prompt in, text out. Throws NoModelKeyError in the degraded state. */
export async function complete(model: string, prompt: string): Promise<string> {
  const apiKey = await getAnthropicKey();
  if (apiKey === null) throw new NoModelKeyError();
  const client = new Anthropic({ apiKey });
  const msg = await client.messages.create({
    model,
    max_tokens: 2000,
    messages: [{ role: "user", content: prompt }],
  });
  return msg.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");
}

export interface KeyProbeResult {
  status: "connected" | "rejected" | "unreachable";
  detail: string;
}

/**
 * The real, cheap "Test connection" call (Settings → Models): lists models
 * rather than running a completion, so it spends no tokens. Takes the key
 * straight from the caller and never persists it — POST /api/v1/models-config/key
 * is the only storage path.
 */
export async function probeKey(apiKey: string): Promise<KeyProbeResult> {
  const client = new Anthropic({ apiKey });
  try {
    await client.models.list({ limit: 1 });
    return { status: "connected", detail: "Anthropic accepted the key." };
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      return {
        status: "rejected",
        detail: "Anthropic rejected the key (401) — paste a current one.",
      };
    }
    return {
      status: "unreachable",
      detail: `Could not reach Anthropic: ${err instanceof Error ? err.message : "unknown error"}.`,
    };
  }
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
