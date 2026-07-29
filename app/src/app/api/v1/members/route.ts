import { sessionEmail } from "@/lib/auth";
import { withChaos } from "@/lib/chaos";
import { listMembers } from "@/lib/store";

/**
 * GET /api/v1/members — Settings → Members slice.
 *
 * THE CALLER'S OWN ROLE IS IN HERE. The entry with `you: true` is the signed-in caller
 * (matched on email), and its `role` is the real `member.role` — so a client that wants
 * to know what it may do reads that field and passes it to `can()` from
 * src/lib/auth/access.ts, which is pure and imports nothing server-only.
 */
export const GET = withChaos(async (req: Request): Promise<Response> =>
  Response.json(await listMembers(await sessionEmail(req))),
);
