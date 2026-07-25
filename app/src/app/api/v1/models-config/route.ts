import { db } from "@/lib/api/store";
import { withChaos } from "@/lib/chaos";

/** GET /api/v1/models-config — Settings → Models & AI + Billing slice.
 * KPI totals (tokens / runs / spend %) are derived client-side from these rows. */
export const GET = withChaos((): Response => Response.json(db.models));
