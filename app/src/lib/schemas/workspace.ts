import { z } from "zod";

/**
 * Settings → General — workspace identity, backed by Better Auth's `organization`
 * row (migrations/0002_auth.sql) rather than a hand-hardcoded object
 * (app/src/app/(workspace)/settings/page.tsx used to inline "Bellbird Coffee").
 *
 * `description`/`region` live in `organization.metadata` (JSON), a column the
 * Better Auth CLI already generated for exactly this — free-form workspace data —
 * so there is no migration for General settings, only for the notification
 * preferences table (0015), which has nowhere else to live.
 */
export const WorkspaceSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  region: z.string(),
});
export type Workspace = z.infer<typeof WorkspaceSchema>;

/** PATCH /api/v1/settings/workspace body — same shape, full replace. */
export const PatchWorkspaceSchema = WorkspaceSchema;
export type PatchWorkspace = z.infer<typeof PatchWorkspaceSchema>;
