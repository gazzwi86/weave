import { requirePermission, requireSession } from "@/lib/api/handler";
import { problem } from "@/lib/api/problems";
import { sseResponse } from "@/lib/api/sse";
import { ingestDocumentSlice } from "@/lib/store/ingest";

type Ctx = { params: Promise<{ id: string }> };

const TERMINAL = new Set(["done", "failed", "unsupported-format-yet"]);
const POLL_MS = 1000;

/**
 * GET /api/v1/ingest/documents/\{id\}/events — extraction progress over SSE
 * (.SPEC.md P5 decisions: "Progress via SSE … for both ingest and interview jobs").
 *
 * Polls the source's own status row (§7: Postgres is the state) every ~1s until it
 * reaches a terminal status, emitting one `status` event per poll — the same
 * shape `GET /documents` reports, so a client can reuse one renderer for both.
 * `sseResponse` (src/lib/api/sse.ts) supplies the required keep-alive pings.
 *
 * NOT run through `withChaos`: that wrapper's response is a single JSON body, and an
 * SSE stream never has one — the session/permission checks it would otherwise skip
 * run explicitly below instead.
 */
export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  const authFailure = (await requireSession(req)) ?? (await requirePermission(req));
  if (authFailure !== null) return authFailure;

  const { id } = await ctx.params;
  const first = await ingestDocumentSlice(id);
  if (first === null) {
    return problem("notFound", {
      detail: `No ingest document with id '${id}'.`,
      instance: new URL(req.url).pathname,
    });
  }

  return sseResponse(async (sse) => {
    let doc = first;
    for (;;) {
      sse.send("status", doc);
      if (TERMINAL.has(doc.status)) return;
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      const next = await ingestDocumentSlice(id);
      if (next === null) return; // deleted mid-stream — nothing more to report
      doc = next;
    }
  });
}
