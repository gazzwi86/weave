/**
 * MCP endpoint (.SPEC.md §5, binding decision 1) — Streamable HTTP, stateless: one
 * `McpServer` + one `WebStandardStreamableHTTPServerTransport` per request, per the
 * SDK's own example (`node_modules/@modelcontextprotocol/sdk/dist/esm/examples/
 * server/honoWebStandardStreamableHttp.js`). No `sessionIdGenerator` is passed, which
 * is what puts the transport in stateless mode per its own doc comment.
 *
 * DELIBERATELY OUTSIDE `/api/v1` — this is MCP protocol framing (JSON-RPC over HTTP),
 * not the BFF's REST contract, so it carries none of `withChaos`'s session-cookie
 * auth, chaos injection or `public/openapi.json` membership. `src/proxy.ts` already
 * excludes all of `/api/**` from its matcher, so no proxy exemption is needed — see
 * app/.notes-mcp.md.
 *
 * Auth is a Bearer agent token (`Authorization: Bearer wvat_...`), resolved by
 * `resolveToken` to the minting human's id + snapshotted role. No session cookies
 * apply here at all. Anything else is a 401 problem+json (RFC 9457, matching the
 * BFF's own error shape even though this route is not itself a BFF route).
 */
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

import { resolveToken } from "@/lib/mcp/tokens";
import { buildMcpServer } from "@/lib/mcp/tools";

function unauthorized(detail: string): Response {
  return new Response(
    JSON.stringify({
      type: "about:blank",
      title: "Unauthorized",
      status: 401,
      detail,
    }),
    { status: 401, headers: { "content-type": "application/problem+json" } },
  );
}

async function handle(req: Request): Promise<Response> {
  const auth = req.headers.get("authorization") ?? "";
  const match = /^Bearer (\S+)$/i.exec(auth);
  const token = match?.[1];
  if (token === undefined) {
    return unauthorized("Missing or malformed Authorization: Bearer <token> header.");
  }
  const principal = await resolveToken(token);
  if (principal === null) return unauthorized("Unknown, malformed or revoked token.");

  const transport = new WebStandardStreamableHTTPServerTransport();
  const server = buildMcpServer(principal);
  await server.connect(transport);
  return transport.handleRequest(req);
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
