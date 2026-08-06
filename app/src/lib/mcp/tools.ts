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
import { GRAPH_TOOLS, runTool, type ToolResult } from "../tools/registry";

import type { AgentPrincipal } from "./tokens";

/**
 * `ok` becomes the value, run through the SAME budget/truncation `forModel` gives
 * the internal model path (ai/tools.ts) — an external agent's context is exactly as
 * finite, and before this fix nothing here said so: a caller got a clipped result
 * indistinguishable from a complete one. A refusal becomes an `isError` result.
 */
const toCallToolResult = (result: ToolResult): CallToolResult =>
  result.ok
    ? { content: [{ type: "text", text: forModel(result.value) }] }
    : { content: [{ type: "text", text: result.detail }], isError: true };

/**
 * Builds one `McpServer` wired to `principal` and `x` (a pool by default; tests pass
 * a rolled-back transaction). Fresh per request — see the module comment.
 */
export function buildMcpServer(
  principal: AgentPrincipal,
  x: Executor = getPool(),
): McpServer {
  const server = new McpServer({ name: "weave-mcp", version: "1.0.0" });
  for (const [name, def] of Object.entries(GRAPH_TOOLS)) {
    server.registerTool(
      name,
      { description: def.description, inputSchema: def.inputSchema },
      async (args: Record<string, unknown>) =>
        toCallToolResult(await runTool(def, args, { principal, x })),
    );
  }
  return server;
}
