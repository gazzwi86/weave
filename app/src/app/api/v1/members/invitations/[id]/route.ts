import { getAuth } from "@/lib/auth";
import { organizationProblem } from "@/lib/api/organization-errors";
import { withChaos } from "@/lib/chaos";

type Ctx = { params: Promise<{ id: string }> };

/**
 * DELETE /api/v1/members/invitations/\{id\} — revoke a pending invite.
 *
 * Owner only: `invitation:cancel` (src/lib/auth/access.ts), same Owner row as
 * `invitation:create`. `auth.api.cancelInvitation` sets the invitation's `status` to
 * `canceled`, which is why `listMembers`'s pending-invite query (src/lib/store/members.ts,
 * `status = 'pending'`) stops returning it — the row this route revokes IS the row the
 * Members screen renders, not a local copy of it.
 */
export const DELETE = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  try {
    await getAuth().api.cancelInvitation({
      headers: req.headers,
      body: { invitationId: id },
    });
    return new Response(null, { status: 204 });
  } catch (e) {
    return organizationProblem(e, instance);
  }
});
