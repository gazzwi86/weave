import { withChaos } from "@/lib/chaos";
import { integrationsSlice } from "@/lib/store";

/** GET /api/v1/integrations — Settings → Integrations slice (also feeds Import's sources). */
export const GET = withChaos(
  async (): Promise<Response> => Response.json(await integrationsSlice()),
);
