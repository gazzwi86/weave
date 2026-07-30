/**
 * Agent-in-the-loop executor for the mcp.tools suite. Connects a driver model
 * (claude-sonnet-5: the realistic mid-tier consumer, decided 2026-07-30) to the
 * running app's /api/mcp over real Streamable HTTP, hands it the case task, and
 * records the tool-call transcript. Everything the agent stages lands on a
 * proposal branch like any other caller; an eval run never merges.
 *
 * Needs a live stack: WEAVE_MCP_TOKEN (mint one over /api/v1/agent-tokens or in
 * Settings) and optionally WEAVE_BASE_URL (default http://localhost:3000). The
 * harness skips session cases loudly when the token is absent, because CI's
 * evals job has a key but not a running app.
 */
import Anthropic from "@anthropic-ai/sdk";

const DRIVER_MODEL = "claude-sonnet-5";

export const sessionEnvReady = () => Boolean(process.env.WEAVE_MCP_TOKEN);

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
