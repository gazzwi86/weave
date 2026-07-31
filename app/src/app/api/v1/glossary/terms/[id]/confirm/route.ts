import { problem } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { confirmTerm } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

/**
 * PATCH /api/v1/glossary/terms/\{id\}/confirm — a Steward's sign-off on an
 * AI-suggested or Contributor-drafted term, moving `status` unconfirmed → published.
 * A separate route from PATCH /glossary/terms/\{id\}: that one edits the fields a
 * Contributor drafts (`glossary:create` tier); this one is the human check on the
 * draft, so it costs `glossary:confirm` (Steward-and-up) — the same "sign-off costs
 * more than the draft" shape as `graph:merge` sitting above `graph:stage`.
 */
export const PATCH = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;
  const name = decodeURIComponent(id);
  const confirmed = await confirmTerm(name);
  if (confirmed === null) {
    return problem("notFound", { detail: `No term named '${name}'.`, instance });
  }
  return Response.json(confirmed);
});
