import { getAuth } from "@/lib/auth";
import { problem } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { revokeToken } from "@/lib/mcp/tokens";

type Ctx = { params: Promise<{ id: string }> };

/**
 * DELETE /api/v1/agent-tokens/{id} — revoke ONE OF THE CALLER'S OWN tokens.
 * `revokeToken` scopes the UPDATE to `user_id = caller`, so an id belonging to
 * someone else 404s exactly like an id that does not exist — the route never
 * confirms another member's token exists (see app/.notes-mcp.md for the still-
 * missing ROUTE_PERMISSIONS row this depends on).
 */
export const DELETE = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const session = await getAuth().api.getSession({ headers: req.headers });
  if (session === null) return problem("unauthorized", { instance });
  const revoked = await revokeToken(session.user.id, id);
  if (!revoked) {
    return problem("notFound", {
      detail: `No token '${id}' for this account.`,
      instance,
    });
  }
  return new Response(null, { status: 204 });
});
