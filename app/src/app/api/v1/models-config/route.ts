import { withChaos } from "@/lib/chaos";
import { modelsSlice } from "@/lib/store";

/** GET /api/v1/models-config — Settings → Models & AI + Billing slice.
 * KPI totals (tokens / runs / spend %) are derived client-side from these rows. */
export const GET = withChaos(
  async (): Promise<Response> => Response.json(await modelsSlice()),
);
