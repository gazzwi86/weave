import { sessionActor } from "@/lib/api/handler";
import { idempotencyLookup, idempotencyStore } from "@/lib/api/idempotency";
import { sessionEmail } from "@/lib/auth";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { PatchMemberSchema } from "@/lib/schemas/members";
import { findMember, setMemberRole } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

/**
 * PATCH /api/v1/members/\{id\} — change a member's role (demonstrative mutation).
 * Supports the `Idempotency-Key` request header.
 *
 * Owner only: `withChaos` → `requirePermission` gates this path on `member:update`
 * (src/lib/auth/access.ts), which is the Owner row of .SPEC.md §2's matrix.
 *
 * ONE VOCABULARY (decided 2026-07-29). This writes `member.role` — the permission
 * `can()` reads — and there is no longer a display label to disagree with it; 0009
 * dropped `principal.role`. Changing someone here changes what they can do.
 *
 * THE LAST-OWNER GUARD lives in the UPDATE's WHERE clause (src/lib/store/members.ts) so
 * two concurrent demotions cannot both pass; this turns it into a 409, because the
 * request is well-formed and authorised and conflicts with the deployment's state.
 *
 * A SUCCESSFUL CHANGE APPENDS A PROVENANCE ACTIVITY, in the same transaction as the
 * UPDATE (item 15) — who granted what, to whom, when. A refused change writes nothing:
 * the guard fires before the ledger insert.
 */
export const PATCH = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;

  const key = req.headers.get("idempotency-key");
  const replay = await idempotencyLookup(instance, key);
  if (replay) return replay;

  const caller = await sessionEmail(req);
  const member = await findMember(id, caller);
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
  // The ACTING Owner, not the member being changed — `sessionActor` is the session
  // user's name, which is the ledger's own actor key (src/lib/store/provenance.ts).
  const result = await setMemberRole(
    id,
    parsed.data.role,
    await sessionActor(req),
    caller,
  );
  if (!result.ok) {
    return result.reason === "last-owner"
      ? problem("conflict", {
          detail:
            "This is the deployment's last Owner — promote another member to Owner " +
            "first. A workspace with no Owner can never have its roles changed again.",
          instance,
        })
      : problem("notFound", {
          detail: `'${id}' has no account in this workspace, so there is no role to change.`,
          instance,
        });
  }
  await idempotencyStore(instance, key, 200, result.member);
  return Response.json(result.member);
});
