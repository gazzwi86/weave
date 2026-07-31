import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { UpdateTermSchema } from "@/lib/schemas/terms";
import { deleteTerm, updateTerm } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

/**
 * PATCH /api/v1/glossary/terms/\{id\} — edit a term's definition/aka/broader/narrower/
 * related/entities (demonstrative mutation). `id` is the term's `skos:prefLabel`
 * (glossary terms have no separate numeric id); the name itself and `status` are not
 * editable here — status only ever changes via confirm.
 *
 * Gated the same tier as POST /glossary/terms (`glossary:create`, via `withChaos` →
 * `requirePermission`, src/lib/auth/access.ts) — editing costs what drafting costs.
 */
export const PATCH = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const name = decodeURIComponent(id);
  const raw: unknown = await req.json().catch(() => null);
  const parsed = UpdateTermSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The term edit did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const updated = await updateTerm(name, parsed.data);
  if (updated === null) {
    return problem("notFound", { detail: `No term named '${name}'.`, instance });
  }
  return Response.json(updated);
});

/**
 * DELETE /api/v1/glossary/terms/\{id\} — remove a term and its `weave:describes`
 * links. Same permission tier as PATCH/POST.
 */
export const DELETE = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const name = decodeURIComponent(id);
  const deleted = await deleteTerm(name);
  if (!deleted) {
    return problem("notFound", { detail: `No term named '${name}'.`, instance });
  }
  return new Response(null, { status: 204 });
});
