import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";
import type { NotificationsResponse } from "@/lib/schemas/notifications";

/** GET /api/v1/notifications — bell + notifications page slice; unread is derived. */
export const GET = withChaos((): Response => {
  const body: NotificationsResponse = {
    items: db.notifications,
    unread: db.notifications.filter((n) => !n.read).length,
  };
  return Response.json(body);
});
