import { withChaos } from "@/lib/chaos";
import { governanceSlice } from "@/lib/store";

/** GET /api/v1/governance — Governance page slice (Documents / Statements / Rules). */
export const GET = withChaos(
  async (): Promise<Response> => Response.json(await governanceSlice()),
);
