import { getAuth, sessionRole } from "@/lib/auth";
import { can } from "@/lib/auth/access";
import { problem } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { revokeToken, revokeTokenAsAdmin } from "@/lib/mcp/tokens";

type Ctx = { params: Promise<{ id: string }> };

/**
 * DELETE /api/v1/agent-tokens/\{id\} — revoke one of the caller's own tokens, or,
 * for the seat that manages members, anyone's.
 *
 * `revokeToken` scopes the UPDATE to `user_id = caller`, so for an ordinary member
 * an id belonging to someone else 404s exactly like an id that does not exist: the
 * route never confirms another member's token exists.
 *
 * An Owner (`settings:manage`) falls through to `revokeTokenAsAdmin`, because
 * offboarding needs it. A departed member's tokens outlive them otherwise: they
 * carry the member's rank, and before this only the minter could revoke them, so
 * killing them meant asking the person who had left. Same path and same method, so
 * the contract is unchanged and only the set of ids an Owner may reach widens.
 */
export const DELETE = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const session = await getAuth().api.getSession({ headers: req.headers });
  if (session === null) return problem("unauthorized", { instance });
  const revoked =
    (await revokeToken(session.user.id, id)) ||
    (can(await sessionRole(req), "settings:manage") && (await revokeTokenAsAdmin(id)));
  if (!revoked) {
    return problem("notFound", {
      detail: `No token '${id}' for this account.`,
      instance,
    });
  }
  return new Response(null, { status: 204 });
});
