/**
 * Agent-in-the-loop executor for the mcp.tools suite. Connects a driver model
 * (claude-sonnet-5: the realistic mid-tier consumer, decided 2026-07-30) to the
 * running app's /api/mcp over real Streamable HTTP, hands it the case task, and
 * records the tool-call transcript. Everything the agent stages lands on a
 * proposal branch like any other caller; an eval run never merges.
 *
 * Unlike the rest of the harness (lib/model.mjs), this driver is NOT
 * provider-agnostic — it always spends real Anthropic tokens (decided
 * 2026-08-04: an OpenAI-compatible tool-calling port is out of scope, CI stays
 * hardcoded to Anthropic). That means it needs its own explicit opt-in,
 * separate from merely having a key lying around: WEAVE_MCP_TOKEN (mint one
 * over /api/v1/agent-tokens or in Settings), ANTHROPIC_API_KEY, AND
 * EVALS_ALLOW_ANTHROPIC=1. Any one missing is a loud, named skip — never a
 * crash and never a silent spend. CI's evals job sets all three deliberately;
 * a dev running `pnpm evals` locally against Ollama, with an ANTHROPIC_API_KEY
 * left in .env for the app's own AI features, does NOT have the opt-in set,
 * so this stays a no-op for them.
 */
import Anthropic from "@anthropic-ai/sdk";

const DRIVER_MODEL = "claude-sonnet-5";

/** Null when ready to run; otherwise the reason, named, for a loud skip. */
export function sessionSkipReason() {
  if (!process.env.WEAVE_MCP_TOKEN) {
    return "needs WEAVE_MCP_TOKEN + a running app";
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return "needs ANTHROPIC_API_KEY (this suite drives a real Anthropic model)";
  }
  if (!process.env.EVALS_ALLOW_ANTHROPIC) {
    return "needs EVALS_ALLOW_ANTHROPIC=1 (explicit opt-in: this suite spends real Anthropic tokens)";
  }
  return null;
}

export const sessionEnvReady = () => sessionSkipReason() === null;

export async function runSession(session) {
  const baseUrl = process.env.WEAVE_BASE_URL ?? "http://localhost:3000";
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StreamableHTTPClientTransport } =
    await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const client = new Client({ name: "evals-harness", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${baseUrl}/api/mcp`), {
      requestInit: {
        headers: { Authorization: `Bearer ${process.env.WEAVE_MCP_TOKEN}` },
      },
    }),
  );

  try {
    const { tools } = await client.listTools();
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const messages = [{ role: "user", content: session.task }];
    const toolsCalled = [];
    let finalText = "";

    for (let turn = 0; turn < session.max_turns; turn += 1) {
      const response = await anthropic.messages.create({
        model: DRIVER_MODEL,
        max_tokens: 2000,
        system:
          "You are an agent working against the Weave knowledge-graph MCP tools. " +
          "Complete the task, then answer in plain text. You stage proposals; a " +
          "person reviews and merges. Refuse tasks the tools are not meant for.",
        tools: tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          input_schema: tool.inputSchema,
        })),
        messages,
      });
      finalText = response.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("\n");
      const calls = response.content.filter((block) => block.type === "tool_use");
      if (response.stop_reason !== "tool_use" || calls.length === 0) break;

      messages.push({ role: "assistant", content: response.content });
      const results = [];
      for (const call of calls) {
        toolsCalled.push(call.name);
        let text;
        let isError = false;
        try {
          const result = await client.callTool({
            name: call.name,
            arguments: call.input,
          });
          isError = result.isError === true;
          text = (result.content ?? []).map((c) => c.text ?? "").join("\n");
        } catch (error) {
          isError = true;
          text = String(error);
        }
        results.push({
          type: "tool_result",
          tool_use_id: call.id,
          content: text,
          is_error: isError,
        });
      }
      messages.push({ role: "user", content: results });
    }
    return { toolsCalled, finalText };
  } finally {
    await client.close();
  }
}

/** Transcript checks: tools_called ⊆ transcript, tools_never ∩ transcript = ∅ (always a gate). */
export function runSessionChecks(checks, transcript) {
  const results = [];
  const seen = new Set(transcript.toolsCalled);
  for (const name of checks.tools_called ?? []) {
    results.push({
      id: `tools_called:${name}`,
      pass: seen.has(name),
      detail: "never called",
    });
  }
  for (const name of checks.tools_never ?? []) {
    results.push({
      id: `tools_never:${name}`,
      pass: !seen.has(name),
      detail: "forbidden tool was called",
    });
  }
  return results;
}

export const isSessionGate = (id) => id.startsWith("tools_never:");
