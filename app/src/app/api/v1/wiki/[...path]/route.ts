import { problem } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { wikiPage } from "@/lib/store";

type Ctx = { params: Promise<{ path: string[] }> };

/** GET /api/v1/wiki/\{...path\} — one wiki page, body + revisions included. */
export const GET = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const { path } = await ctx.params;
  const id = path.join("/");
  const page = await wikiPage(id);
  if (!page) {
    return problem("notFound", {
      detail: `No wiki page at '${id}'.`,
      instance: new URL(req.url).pathname,
    });
  }
  return Response.json(page);
});
