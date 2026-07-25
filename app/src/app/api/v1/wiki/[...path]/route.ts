import { problem } from "@/lib/api/problems";
import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";

type Ctx = { params: Promise<{ path: string[] }> };

/** GET /api/v1/wiki/{...path} — one wiki page, body + revisions included. */
export const GET = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const { path } = await ctx.params;
  const id = path.join("/");
  const page = db.wiki.pages.find((p) => p.id === id);
  if (!page) {
    return problem("notFound", {
      detail: `No wiki page at '${id}'.`,
      instance: new URL(req.url).pathname,
    });
  }
  return Response.json(page);
});
