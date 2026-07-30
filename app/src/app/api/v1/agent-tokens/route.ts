import { getAuth, sessionRole } from "@/lib/auth";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import {
  NewAgentTokenSchema,
  type AgentToken,
  type MintedAgentToken,
} from "@/lib/schemas/agent-tokens";
import { listTokens, mintToken } from "@/lib/mcp/tokens";

/**
 * Agent-scoped tokens (.SPEC.md §2 "Agent identity", decided 2026-07-30). Any
 * signed-in member manages their OWN tokens — this is not an admin surface, it is
 * the caller minting a bearer credential for an MCP client acting on their behalf.
 *
 * NOTE (see app/.notes-mcp.md): `POST`/`DELETE` here need a ROUTE_PERMISSIONS row in
 * src/lib/auth/access.ts — `graph:read` (every role, since a member manages only
 * their own tokens) — which this agent could not add (file ownership). Until that
 * row lands, `withChaos` denies both as "unmapped".
 */
export const GET = withChaos(async (req: Request): Promise<Response> => {
  const session = await getAuth().api.getSession({ headers: req.headers });
  if (session === null)
    return problem("unauthorized", { instance: new URL(req.url).pathname });
  const rows = await listTokens(session.user.id);
  return Response.json(rows satisfies AgentToken[]);
});

export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const session = await getAuth().api.getSession({ headers: req.headers });
  if (session === null) return problem("unauthorized", { instance });
  const raw: unknown = await req.json().catch(() => null);
  const parsed = NewAgentTokenSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The token request did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const role = await sessionRole(req);
  if (role === null) return problem("unauthorized", { instance });
  const minted = await mintToken(session.user.id, role, parsed.data.label);
  return Response.json(minted satisfies MintedAgentToken, {
    status: 201,
    headers: { Location: "/api/v1/agent-tokens" },
  });
});
