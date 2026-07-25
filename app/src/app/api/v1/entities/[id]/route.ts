import { problem } from "@/lib/api/problems";
import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";
import type { EntityDetail } from "@/lib/schemas/graph";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/entities/{id} — inspector slice: entity + typed relations + terms + wiki link. */
export const GET = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const { id } = await ctx.params;
  const entity = db.graph.nodes.find((n) => n.id === id);
  if (!entity) {
    return problem("notFound", {
      detail: `No entity with id '${id}'.`,
      instance: new URL(req.url).pathname,
    });
  }

  const nodeRef = (nid: string): EntityDetail["relations"][number]["entity"] => {
    const n = db.graph.nodes.find((x) => x.id === nid);
    return n
      ? { id: n.id, name: n.name, kind: n.kind }
      : { id: nid, name: nid, kind: "artefact" };
  };
  const relations: EntityDetail["relations"] = db.graph.edges
    .filter((e) => e.source === id || e.target === id)
    .map((e) => ({
      direction: e.source === id ? "out" : "in",
      connector: e.connector,
      connectorLabel: db.graph.connectors[e.connector].label,
      entity: nodeRef(e.source === id ? e.target : e.source),
    }));
  const wikiPage = db.wiki.pages.find((p) => p.entities.includes(id));

  const body: EntityDetail = {
    entity,
    kind: { id: entity.kind, ...db.graph.kinds[entity.kind] },
    relations,
    terms: db.terms
      .filter((t) => t.entities.includes(id))
      .map((t) => ({ term: t.term, definition: t.definition, status: t.status })),
    wikiPage: wikiPage ? { id: wikiPage.id, title: wikiPage.title } : null,
  };
  return Response.json(body);
});
