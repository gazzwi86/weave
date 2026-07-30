import { requirePermission, requireSession } from "@/lib/api/handler";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { sseResponse } from "@/lib/api/sse";
import { getPool } from "@/lib/db/pool";
import { checkpointIfDue, replyTurn, toInterviewClaim } from "@/lib/interviews/engine";
import { NewUtteranceSchema } from "@/lib/schemas/interviews";
import {
  appendUtterance,
  claimsForSession,
  getSessionMeta,
} from "@/lib/store/interviews";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/interviews/sessions/\{id\}/utterances — one SME turn. Stores it,
 * runs a checkpoint distillation if the turn count just crossed a boundary
 * (CHECKPOINT_EVERY in engine.ts), then the AI's reply — over SSE, per .SPEC.md's
 * P5 decision ("Progress via SSE … for both ingest and interview jobs").
 *
 * ponytail: one "claims" event (if any) then one "reply" event, not token-level
 * streaming — `complete()` is a single-shot call (see engine.ts's Agent SDK
 * finding), so there is nothing to stream mid-generation yet. Upgrade path:
 * a streaming `complete()` variant would turn "reply" into incremental chunks.
 *
 * NOT run through `withChaos`: same reason as the ingest events route — an SSE
 * stream has no single JSON body for a chaos fault to replace, so the session/
 * permission checks it would otherwise run are done explicitly below instead.
 */
// The same requireSession + requirePermission pair withChaos would run is called
// on the first line below; only chaos fault injection is skipped, because an SSE
// stream has no JSON body for a fault to replace.
// nosemgrep: no-mutating-route-without-permission
export async function POST(req: Request, ctx: Ctx): Promise<Response> {
  const instance = new URL(req.url).pathname;
  const authFailure = (await requireSession(req)) ?? (await requirePermission(req));
  if (authFailure !== null) return authFailure;

  const { id } = await ctx.params;
  const pool = getPool();
  const session = await getSessionMeta(pool, id);
  if (session === null) {
    return problem("notFound", {
      detail: `No interview session with id '${id}'.`,
      instance,
    });
  }

  const raw: unknown = await req.json().catch(() => null);
  const parsed = NewUtteranceSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The utterance did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }

  await appendUtterance(pool, id, "sme", parsed.data.text);

  return sseResponse(async (sse) => {
    const distilled = await checkpointIfDue(pool, id);
    if (distilled.length > 0) {
      const rows = await claimsForSession(pool, id);
      const ids = new Set(distilled.map((d) => d.id));
      sse.send("claims", rows.filter((r) => ids.has(r.id)).map(toInterviewClaim));
    }
    const reply = await replyTurn(pool, id);
    sse.send("reply", { who: reply.speaker, text: reply.text });
  });
}
