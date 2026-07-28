import { idempotencyLookup, idempotencyStore } from "@/lib/api/idempotency";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { PatchMemberSchema } from "@/lib/schemas/members";
import { findMember, setMemberRole } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

/**
 * PATCH /api/v1/members/{id} — change a member's role (demonstrative mutation).
 * Supports the `Idempotency-Key` request header.
 *
 * Owner only: `withChaos` → `requirePermission` gates this path on `member:update`
 * (src/lib/auth/access.ts), which is the Owner row of .SPEC.md §2's matrix.
 *
 * ponytail: TWO ROLE VOCABULARIES, and this route writes the one that does NOT grant
 * anything. `principal.role` is the DISPLAY role the Members screen shows — "Workspace
 * admin" / "Modeller" / "Reviewer", CHECK-constrained in migrations/0003 — while the
 * permission role is `member.role` (owner / steward / contributor / reader), which has
 * no API surface at all: an Owner changes it with SQL. Ceiling: setting someone to
 * "Workspace admin" here grants them nothing, and the screen lies about what it does.
 * Upgrade path: this route writes both — Better Auth's own
 * `/api/auth/organization/update-member-role` for the permission, `setMemberRole` for
 * the label — with `PatchMemberSchema` widened to the four role names and 0003's
 * `principal_person_role` CHECK migrated to match. Deliberately not done in the same
 * change as the enforcement: the matrix had to be enforced before it was editable.
 */
export const PATCH = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;

  const key = req.headers.get("idempotency-key");
  const replay = await idempotencyLookup(instance, key);
  if (replay) return replay;

  const member = await findMember(id);
  if (!member) {
    return problem("notFound", { detail: `No member with id '${id}'.`, instance });
  }
  if (member.type === "agent") {
    return problem("conflict", {
      detail: "Agent principals are scope-bound — their role cannot be changed here.",
      instance,
    });
  }
  const raw: unknown = await req.json().catch(() => null);
  const parsed = PatchMemberSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The role change did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const updated = await setMemberRole(id, parsed.data.role);
  if (updated === null) {
    return problem("notFound", { detail: `No member with id '${id}'.`, instance });
  }
  await idempotencyStore(instance, key, 200, updated);
  return Response.json(updated);
});
