import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { StatementPatchSchema } from "@/lib/schemas/governance";
import { deleteStatement, updateStatement } from "@/lib/store";

type Ctx = { params: Promise<{ name: string }> };

/** PATCH /api/v1/governance/statement/\{name\} — edit a statement's fields in place.
 * Same `graph:stage` seat as creating one (src/lib/auth/access.ts). */
export const PATCH = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const { name } = await ctx.params;
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = StatementPatchSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The statement patch did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const updated = await updateStatement(name, parsed.data);
  if (updated === null) {
    return problem("notFound", { detail: `No statement named '${name}'.`, instance });
  }
  return Response.json(updated);
});

/** DELETE /api/v1/governance/statement/\{name\} — same seat as PATCH. */
export const DELETE = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const { name } = await ctx.params;
  const deleted = await deleteStatement(name);
  if (!deleted) {
    return problem("notFound", {
      detail: `No statement named '${name}'.`,
      instance: new URL(req.url).pathname,
    });
  }
  return new Response(null, { status: 204 });
});
