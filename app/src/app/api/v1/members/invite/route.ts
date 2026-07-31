import { getAuth, organizationId, sessionRole } from "@/lib/auth";
import { canManageMember } from "@/lib/auth/access";
import { organizationProblem } from "@/lib/api/organization-errors";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { InviteMemberSchema } from "@/lib/schemas/members";

/**
 * POST /api/v1/members/invite — invite someone to the workspace.
 *
 * `withChaos` gates this on `invitation:create` (src/lib/auth/access.ts), which
 * opens at Steward. TARGET-AWARE, same as PATCH /members/\{id\}: `canManageMember`
 * below refuses a Steward inviting at a role at or above their own rank (there is
 * no CURRENT role to check for an invite — only the role being granted). An Owner
 * is unrestricted. The plugin's own `creatorRole` check (`auth.api.createInvitation`,
 * mapped by `organizationProblem` below) is a second, independent enforcement of the
 * same "nobody invites above their own rank" rule.
 *
 * DOES NOT HAND-ROLL A TOKEN. `auth.api.createInvitation` is the organization plugin's
 * own endpoint — it writes a real `invitation` row (id from Better Auth's own
 * `generateId`, a 32-char string from `crypto.getRandomValues`: unguessable), single-use
 * (`status` pending → accepted/rejected/canceled, `acceptInvitation` requires
 * `fromStatus: "pending"`), and expiring (`expiresAt`, 48h default,
 * `acceptInvitation` refuses an expired row). It also sends the mail, via
 * `sendInvitationEmail` (src/lib/auth/index.ts).
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = InviteMemberSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The invite did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }

  const orgId = await organizationId();
  if (orgId === null) {
    return problem("conflict", {
      detail: "This deployment has no workspace yet — sign up the first Owner first.",
      instance,
    });
  }
  if (!canManageMember(await sessionRole(req), parsed.data.role)) {
    return problem("forbidden", {
      detail: "invitation:create — that role is not below yours.",
      instance,
    });
  }

  try {
    const invitation = await getAuth().api.createInvitation({
      headers: req.headers,
      body: { email: parsed.data.email, role: parsed.data.role, organizationId: orgId },
    });
    return Response.json(invitation, { status: 201 });
  } catch (e) {
    return organizationProblem(e, instance);
  }
});
