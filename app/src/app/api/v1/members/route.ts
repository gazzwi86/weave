import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";

/** GET /api/v1/members — Settings → Members slice. */
export const GET = withChaos((): Response => Response.json(db.members));
