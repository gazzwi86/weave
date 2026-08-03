import { isAiConfigError } from "@/lib/ai/complete";
import { problem } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { getPool } from "@/lib/db/pool";
import { finishSession } from "@/lib/interviews/engine";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/interviews/sessions/\{id\}/finish — one narrative pass over the whole
 * transcript, staged as a PAGE change on the session's proposal alongside any
 * confirmed claims (.SPEC.md §10: one mixed changeset, binding decision). A
 * session with nothing confirmed still gets a narrative draft back in the response,
 * it just has nowhere to stage — see engine.ts's `finishSession`.
 */
export const POST = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const { id } = await ctx.params;
  let draft;
  try {
    draft = await finishSession(getPool(), id);
  } catch (e) {
    // Same family as session creation: no key, wrong tier, a timeout, or an
    // empty reply → 400, never a 500.
    if (isAiConfigError(e)) {
      return problem("validationFailed", {
        detail: e.message,
        instance: new URL(req.url).pathname,
      });
    }
    throw e;
  }
  if (draft === null) {
    return problem("notFound", {
      detail: `No interview session with id '${id}'.`,
      instance: new URL(req.url).pathname,
    });
  }
  return Response.json({ id, status: "complete", wikiDraft: draft });
});
