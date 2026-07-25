import { parseFilter } from "@/lib/api/filter";
import { pageHeaders, pageRequest } from "@/lib/api/paginate";
import { withChaos } from "@/lib/chaos";
import { entitiesPage } from "@/lib/store";

/**
 * GET /api/v1/entities — Entities page list slice.
 * RFC 7644-style `filter` (e.g. `kind eq "task" and name co "loyal"`),
 * RFC 5988 Link-header pagination (`page`, `perPage`).
 * Filterable attributes: id, kind, name, status, domain, updatedBy.
 */
export const GET = withChaos(async (req: Request): Promise<Response> => {
  const url = new URL(req.url);
  const raw = url.searchParams.get("filter");
  const page = pageRequest(url);
  const { rows, total } = await entitiesPage(raw === null ? [] : parseFilter(raw), page);
  return Response.json(rows, { headers: pageHeaders(url, page, total) });
});
