import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";
import type { WikiListResponse } from "@/lib/schemas/wiki";

/** GET /api/v1/wiki — wiki nav slice: sections + page metadata for the tree. */
export const GET = withChaos((): Response => {
  const body: WikiListResponse = {
    types: db.wiki.types,
    sections: db.wiki.sections,
    pages: db.wiki.pages.map((p) => ({
      id: p.id,
      title: p.title,
      type: p.type,
      tags: p.tags,
      entities: p.entities,
      ...(p.governanceDoc === undefined ? {} : { governanceDoc: p.governanceDoc }),
      by: p.by,
      when: p.when,
    })),
  };
  return Response.json(body);
});
