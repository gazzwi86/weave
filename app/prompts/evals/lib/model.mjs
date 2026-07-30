/**
 * Model calls for the eval harness. Mirrors src/lib/ai/anthropic.ts complete()
 * (max_tokens, text-block join, fence stripping) but reads the key from env
 * only: evals are BYO-key by design, never the DB-stored key.
 */
import Anthropic from "@anthropic-ai/sdk";

let client;

export function requireKey() {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("evals need ANTHROPIC_API_KEY in the environment (BYO key)");
  }
}

export async function complete(model, prompt) {
  requireKey();
  client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const response = await client.messages.create({
    model,
    max_tokens: 2000,
    messages: [{ role: "user", content: prompt }],
  });
  return response.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");
}

/** Strip a single wrapping code fence, tolerating a language tag. */
export function unfence(text) {
  const match = /^```[a-z]*\n([\s\S]*?)\n```\s*$/.exec(text.trim());
  return match ? match[1] : text.trim();
}
