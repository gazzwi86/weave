import { apiError } from "@/lib/api/handler";
import { paginate } from "@/lib/api/paginate";
import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";
import type { ActivityResponse } from "@/lib/schemas/activity";

/**
 * GET /api/v1/activity — PROV-O ledger slice, paginated (Link headers).
 * Simple query filters: `agent`, `type`, `from`, `to` (ISO dates).
 */
export const GET = withChaos((req: Request): Response => {
  const url = new URL(req.url);
  const q = url.searchParams;
  try {
    const agent = q.get("agent");
    const type = q.get("type");
    const from = q.get("from") ?? "0000";
    const to = q.get("to") ?? "9999";
    const filtered = db.activity.log.filter(
      (e) =>
        (agent === null || e.agent === agent) &&
        (type === null || e.type === type) &&
        e.date >= from &&
        e.date <= to,
    );
    const { items, headers } = paginate(filtered, url);
    const body: ActivityResponse = { agents: db.activity.agents, items };
    return Response.json(body, { headers });
  } catch (e) {
    return apiError(e, url.pathname);
  }
});
