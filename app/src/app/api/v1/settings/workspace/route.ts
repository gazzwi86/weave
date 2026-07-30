import { problem, zodIssuesToErrors } from "@/lib/api/problems";
import { withChaos } from "@/lib/chaos";
import { PatchWorkspaceSchema } from "@/lib/schemas/workspace";
import { updateWorkspace, workspaceSlice } from "@/lib/store";

/**
 * GET /api/v1/settings/workspace — Settings → General slice: the organization's
 * name/description/region (src/lib/store/settings.ts's `workspaceSlice`, backed
 * by Better Auth's `organization` row). Every role reads it (matrix: settings:read).
 */
export const GET = withChaos(async (): Promise<Response> =>
  Response.json(await workspaceSlice()),
);

/**
 * PATCH /api/v1/settings/workspace — edit workspace identity.
 *
 * Owner-only via ROUTE_PERMISSIONS ("settings:manage", src/lib/auth/access.ts) —
 * the same rank as model keys and integrations, .SPEC.md §2's "manage members and
 * roles, model keys, integrations" row. There is no separate Steward-tier
 * permission for workspace identity in the matrix, and the rules for this change
 * are explicit that inventing one is out of scope: reuse the existing rank helper.
 */
export const PATCH = withChaos(async (req: Request): Promise<Response> => {
  const instance = new URL(req.url).pathname;
  const raw: unknown = await req.json().catch(() => null);
  const parsed = PatchWorkspaceSchema.safeParse(raw);
  if (!parsed.success) {
    return problem("validationFailed", {
      detail: "The workspace settings did not validate.",
      instance,
      errors: zodIssuesToErrors(parsed.error.issues),
    });
  }
  return Response.json(await updateWorkspace(parsed.data));
});
