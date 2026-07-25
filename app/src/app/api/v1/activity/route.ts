import { pageHeaders, pageRequest } from "@/lib/api/paginate";
import { withChaos } from "@/lib/chaos";
import { activityPage } from "@/lib/store";

/**
 * GET /api/v1/activity — PROV-O ledger slice, paginated (Link headers).
 * Simple query filters: `agent`, `type`, `from`, `to` (ISO dates).
 */
export const GET = withChaos(async (req: Request): Promise<Response> => {
  const url = new URL(req.url);
  const q = url.searchParams;
  const page = pageRequest(url);
  const { slice, total } = await activityPage(
    {
      agent: q.get("agent"),
      type: q.get("type"),
      from: q.get("from") ?? "0000",
      to: q.get("to") ?? "9999",
    },
    page,
  );
  return Response.json(slice, { headers: pageHeaders(url, page, total) });
});
