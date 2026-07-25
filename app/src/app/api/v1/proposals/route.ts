import { withChaos } from "@/lib/chaos";
import { proposalsSlice } from "@/lib/store";

/** GET /api/v1/proposals — Versions & changes page slice. */
export const GET = withChaos(
  async (): Promise<Response> => Response.json(await proposalsSlice()),
);
