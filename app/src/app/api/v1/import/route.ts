import { withChaos } from "@/lib/chaos";
import { importQueueSlice } from "@/lib/store/import";

/**
 * GET /api/v1/import — Import screen's "In review" queue: every AI-derived
 * `proposal_change` still pending, across every ingest document that staged it.
 * Accept/reject rides the existing `PATCH /api/v1/proposals/{id}/changes/{seq}` —
 * this route only lists what is waiting.
 */
export const GET = withChaos(async (): Promise<Response> =>
  Response.json(await importQueueSlice()),
);
