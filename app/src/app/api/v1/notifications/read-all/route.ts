import { sessionMemberId } from "@/lib/auth";
import { problem } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { markAllNotificationsRead } from "@/lib/store";

/**
 * POST /api/v1/notifications/read-all — "Mark all read", for the calling member
 * only (migration 0015). Returns the resulting slice (unread: 0) so the caller can
 * replace its cache from one response instead of refetching.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const memberId = await sessionMemberId(req);
  if (memberId === null) {
    return problem("unauthorized", { instance: new URL(req.url).pathname });
  }
  return Response.json(await markAllNotificationsRead(memberId));
});
