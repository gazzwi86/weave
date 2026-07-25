import { withChaos } from "@/lib/chaos";
import { glossarySlice } from "@/lib/store";

/** GET /api/v1/glossary — Glossary page slice: terms + coverage gaps (derived). */
export const GET = withChaos(
  async (): Promise<Response> => Response.json(await glossarySlice()),
);
