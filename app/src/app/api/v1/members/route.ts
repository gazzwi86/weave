import { withChaos } from "@/lib/chaos";
import { listMembers } from "@/lib/store";

/** GET /api/v1/members — Settings → Members slice. */
export const GET = withChaos(
  async (): Promise<Response> => Response.json(await listMembers()),
);
