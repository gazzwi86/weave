import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";

/** GET /api/v1/integrations — Settings → Integrations slice (also feeds Import's sources). */
export const GET = withChaos((): Response => Response.json(db.integrations));
