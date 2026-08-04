import { isAiConfigError } from "@/lib/ai/complete";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { sessionActor, sessionPrincipal } from "@/lib/api/handler";
import { withChaos } from "@/lib/chaos";
import { getPool } from "@/lib/db/pool";
import { openingTurn } from "@/lib/interviews/engine";
import { EXPERIMENTAL_TECHNIQUES, NewSessionSchema } from "@/lib/schemas/interviews";
import { createSession } from "@/lib/store/interviews";

/**
 * POST /api/v1/interviews/sessions — starts a live interview: creates the session
 * row and its first (AI) turn in one call, so the caller has something to show the
 * SME immediately (.SPEC.md P5: "technique body = session skeleton; the agent probes
 * freely inside it"). Nothing here writes to the graph — see engine.ts's module doc.
 */
export const POST = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = NewSessionSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The new session did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }

  const pool = getPool();
  const actor = await sessionActor(req);
  const session = await createSession(pool, { ...parsed.data, createdBy: actor });
  let opening;
  try {
    opening = await openingTurn(pool, session.id, await sessionPrincipal(req));
  } catch (e) {
    // The §7 degraded state plus every model-config failure (wrong tier,
    // timeout, empty reply), same shape as /ask: a 400 the UI can render as
    // ConnectKeyNotice or the message itself, never a 500.
    if (isAiConfigError(e)) {
      return problem("validationFailed", { detail: e.message, instance });
    }
    throw e;
  }

  return Response.json(
    {
      id: session.id,
      topic: session.topic,
      technique: session.technique,
      experimental: EXPERIMENTAL_TECHNIQUES.has(session.technique),
      status: session.status,
      opening: { who: opening.speaker, text: opening.text },
    },
    { status: 201 },
  );
});
