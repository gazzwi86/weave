/**
 * The EXTERNAL exposure of the graph tools: one `McpServer` per request (stateless,
 * .SPEC.md §5), built fresh for each `AgentPrincipal` so every handler closes over
 * the CALLING token's snapshotted role with no risk of one request's principal
 * leaking into another's.
 *
 * This file is now an ADAPTER, not an implementation. Every tool body, description
 * and argument schema lives in `src/lib/tools/registry.ts`, which the app's own
 * model calls read through `src/lib/ai/tools.ts`. One behaviour, two exposures: an
 * external MCP client and the internal model call the same code.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { forModel } from "../ai/tools";
import { getPool, type Executor } from "../db/pool";
import { enabledTools, GRAPH_TOOLS, runTool, type ToolResult } from "../tools/registry";

import type { AgentPrincipal } from "./tokens";

/**
 * `ok` becomes the value, run through the SAME budget/truncation `forModel` gives
 * the internal model path (ai/tools.ts) — an external agent's context is exactly as
 * finite, and before this fix nothing here said so: a caller got a clipped result
 * indistinguishable from a complete one.
 *
 * A REFUSAL IS JSON, NOT PROSE. It used to be the bare sentence in an `isError`
 * text block, which an external agent could only regex — so "nothing at that IRI",
 * "your token may not do that" and "the engine timed out" all arrived as
 * indistinguishable English. It now carries the `code` the registry declared and
 * the `retryable` flag derived from it, which is the one bit that changes what a
 * caller does next. The sentence stays, under `error`, because a model reads it.
 */
const toCallToolResult = (result: ToolResult): CallToolResult =>
  result.ok
    ? { content: [{ type: "text", text: forModel(result.value) }] }
    : {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              error: result.detail,
              code: result.code,
              retryable: result.retryable,
            }),
          },
        ],
        isError: true,
      };

/**
 * Builds one `McpServer` wired to `principal` and `x` (a pool by default; tests pass
 * a rolled-back transaction). Fresh per request — see the module comment.
 */
export function buildMcpServer(
  principal: AgentPrincipal,
  x: Executor = getPool(),
): McpServer {
  const server = new McpServer({ name: "weave-mcp", version: "1.0.0" });
  // The PUBLISHED subset, not every body in the registry: `enabledTools()` owns
  // that decision for this adapter and for the model-facing one alike, so the two
  // exposures cannot drift into offering different sets.
  for (const name of enabledTools()) {
    const def = GRAPH_TOOLS[name];
    server.registerTool(
      name,
      { description: def.description, inputSchema: def.inputSchema },
      async (args: Record<string, unknown>) =>
        toCallToolResult(await runTool(def, args, { principal, x })),
    );
  }
  return server;
}
