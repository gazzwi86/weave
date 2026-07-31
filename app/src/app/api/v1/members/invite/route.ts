import { getAuth, organizationId } from "@/lib/auth";
import { organizationProblem } from "@/lib/api/organization-errors";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { InviteMemberSchema } from "@/lib/schemas/members";

/**
 * POST /api/v1/members/invite — invite someone to the workspace.
 *
 * Owner only: `withChaos` gates this on `invitation:create` (src/lib/auth/access.ts),
 * the Owner row of .SPEC.md §2's matrix — "nobody may invite at a rank above their
 * own" holds trivially today because invitation:create IS the Owner rank, and there
 * is a second, independent enforcement of the same rule inside
 * `auth.api.createInvitation` itself (the plugin's own `creatorRole` check, mapped by
 * `organizationProblem` below).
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
