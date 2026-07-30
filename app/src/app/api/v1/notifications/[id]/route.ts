import { sessionMemberId } from "@/lib/auth";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { MarkNotificationReadSchema } from "@/lib/schemas/notifications";
import { markNotificationRead, notificationsSlice } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

/**
 * PATCH /api/v1/notifications/\{id\} — mark one notification read, for the calling
 * member only (migration 0015: `notification_read` keys on `member.id`, so this
 * never marks the row read for anyone else). Gated on `graph:read` — the "own
 * resource" reader-rank pattern src/lib/auth/access.ts already uses for
 * agent-tokens, not an admin action.
 */
export const PATCH = withChaos(async (req: Request, ctx: Ctx): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const { id } = await ctx.params;

  const memberId = await sessionMemberId(req);
  if (memberId === null) return problem("unauthorized", { instance });

  const raw: unknown = await req.json().catch(() => null);
  const parsed = MarkNotificationReadSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The mark-read request did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }

  const found = await markNotificationRead(id, memberId);
  if (!found) {
    return problem("notFound", { detail: `No notification '${id}'.`, instance });
  }
  const slice = await notificationsSlice(memberId);
  const notification = slice.items.find((n) => n.id === id);
  // Unreachable in practice — markNotificationRead just confirmed the row exists —
  // but the type is Notification | undefined, so this is the honest 404 and not a
  // non-null assertion.
  if (notification === undefined) {
    return problem("notFound", { detail: `No notification '${id}'.`, instance });
  }
  return Response.json(notification);
});
