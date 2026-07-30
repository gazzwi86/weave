import { problem } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { getPool } from "@/lib/db/pool";
import { sessionDetail } from "@/lib/interviews/engine";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/interviews/sessions/\{id\} — transcript so far + claim cards, for reload/poll. */
export const GET = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const { id } = await ctx.params;
  const detail = await sessionDetail(getPool(), id);
  if (detail === null) {
    return problem("notFound", {
      detail: `No interview session with id '${id}'.`,
      instance: new URL(req.url).pathname,
    });
  }
  return Response.json(detail);
});
