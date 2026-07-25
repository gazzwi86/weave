import { idempotencyLookup, idempotencyStore } from "@/lib/api/idempotency";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";
import { PatchMemberSchema } from "@/lib/schemas/members";

type Ctx = { params: Promise<{ id: string }> };

/**
 * PATCH /api/v1/members/{id} — change a member's role (demonstrative mutation).
 * Supports the `Idempotency-Key` request header. In-memory only.
 */
export const PATCH = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;

  const key = req.headers.get("idempotency-key");
  const replay = idempotencyLookup(instance, key);
  if (replay) return replay;

  const member = db.members.find((m) => m.id === id);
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
  member.role = parsed.data.role;
  idempotencyStore(instance, key, 200, member);
  return Response.json(member);
});
