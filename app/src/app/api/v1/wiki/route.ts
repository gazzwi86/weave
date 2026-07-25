import { withChaos } from "@/lib/chaos";
import { wikiList } from "@/lib/store";

/** GET /api/v1/wiki — wiki nav slice: sections + page metadata for the tree. */
export const GET = withChaos(
  async (): Promise<Response> => Response.json(await wikiList()),
);
