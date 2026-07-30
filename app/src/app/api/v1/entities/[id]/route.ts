import { problem } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { entityDetail } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/entities/\{id\} — inspector slice: entity + typed relations + terms + wiki link. */
export const GET = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const { id } = await ctx.params;
  const detail = await entityDetail(id);
  if (!detail) {
    return problem("notFound", {
      detail: `No entity with id '${id}'.`,
      instance: new URL(req.url).pathname,
    });
  }
  return Response.json(detail);
});
