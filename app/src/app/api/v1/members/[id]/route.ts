import { idempotencyLookup, idempotencyStore } from "@/lib/api/idempotency";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { PatchMemberSchema } from "@/lib/schemas/members";
import { findMember, setMemberRole } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

/**
 * PATCH /api/v1/members/{id} — change a member's role (demonstrative mutation).
 * Supports the `Idempotency-Key` request header.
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
