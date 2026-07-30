import { problem } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { findProposal } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/proposals/\{id\} — one proposal with its changes and conflicts. */
export const GET = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const { id } = await ctx.params;
  const proposal = await findProposal(id);
  if (!proposal) {
    return problem("notFound", {
      detail: `No proposal with id '${id}'.`,
      instance: new URL(req.url).pathname,
    });
  }
  return Response.json(proposal);
});
