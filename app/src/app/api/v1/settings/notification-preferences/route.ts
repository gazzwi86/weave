import { getAuth } from "@/lib/auth";
import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { PatchNotificationPreferenceSchema } from "@/lib/schemas/notification-preferences";
import { notificationPreferencesSlice, setNotificationPreference } from "@/lib/store";

/**
 * Per-member notification preference overrides (migrations/0015). Self-service —
 * every signed-in member manages their OWN preferences, so both routes are gated
 * on `settings:read` (every role, matrix: .SPEC.md §2) rather than
 * `settings:manage` (Owner-only) — the same reasoning POST/DELETE
 * /api/v1/agent-tokens uses for a member's own resource (`graph:read`, not an
 * admin permission). `withChaos` has already required a session by the time
 * either handler runs; the explicit re-check here mirrors GET
 * /api/v1/agent-tokens, which resolves the caller's user id the same way.
 */
export const GET = withChaos(async (req: Request): Promise<Response> => {
  const session = await getAuth().api.getSession({ headers: req.headers });
  if (session === null) {
    return problem("unauthorized", { instance: new URL(req.url).pathname });
  }
  return Response.json(await notificationPreferencesSlice(session.user.id));
});

export const PATCH = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const session = await getAuth().api.getSession({ headers: req.headers });
  if (session === null) return problem("unauthorized", { instance });
  const raw: unknown = await req.json().catch(() => null);
  const parsed = PatchNotificationPreferenceSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The preference change did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  const prefs = await setNotificationPreference(
    session.user.id,
    parsed.data.id,
    parsed.data.enabled,
  );
  return Response.json(prefs);
});
