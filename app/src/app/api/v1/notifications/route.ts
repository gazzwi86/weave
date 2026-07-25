import { withChaos } from "@/lib/chaos";
import { notificationsSlice } from "@/lib/store";

/** GET /api/v1/notifications — bell + notifications page slice; unread is derived. */
export const GET = withChaos(
  async (): Promise<Response> => Response.json(await notificationsSlice()),
);
