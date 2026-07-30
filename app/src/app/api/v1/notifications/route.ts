import { sessionMemberId } from "@/lib/auth";
import { problem } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { notificationsSlice } from "@/lib/store";

/**
 * GET /api/v1/notifications — bell + notifications page slice; unread is derived.
 * Read state is per member (migration 0015), so the slice needs the caller's
 * `member.id` — `withChaos` already guarantees a session before this runs.
 */
export const GET = withChaos(async (req: Request): Promise<Response> => {
  const memberId = await sessionMemberId(req);
  if (memberId === null) {
    return problem("unauthorized", { instance: new URL(req.url).pathname });
  }
  return Response.json(await notificationsSlice(memberId));
});
