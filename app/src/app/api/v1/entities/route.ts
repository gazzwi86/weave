import { applyFilter, parseFilter } from "@/lib/api/filter";
import { apiError } from "@/lib/api/handler";
import { paginate } from "@/lib/api/paginate";
import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";

/**
 * GET /api/v1/entities — Entities page list slice.
 * RFC 7644-style `filter` (e.g. `kind eq "task" and name co "loyal"`),
 * RFC 5988 Link-header pagination (`page`, `perPage`).
 * Filterable attributes: id, kind, name, status, domain, updatedBy.
 */
export const GET = withChaos((req: Request): Response => {
  const url = new URL(req.url);
  try {
    const raw = url.searchParams.get("filter");
    const clauses = raw === null ? [] : parseFilter(raw);
    const filtered = applyFilter(db.graph.nodes, clauses);
    const { items, headers } = paginate(filtered, url);
    return Response.json(items, { headers });
  } catch (e) {
    return apiError(e, url.pathname);
  }
});
