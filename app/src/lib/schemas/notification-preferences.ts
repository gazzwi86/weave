import { z } from "zod";

/**
 * Settings → Notifications preference overrides (migrations/0015). Sparse: a key
 * is present only for a preference a member has explicitly flipped away from its
 * default — SettingsNotificationsTemplate.tsx's GROUPS table still owns the
 * default, the label and the description, all of which are UI content, not data.
 */
export const NotificationPreferencesSchema = z.record(z.string(), z.boolean());
export type NotificationPreferences = z.infer<typeof NotificationPreferencesSchema>;

/** PATCH /api/v1/settings/notification-preferences body — one toggle at a time. */
export const PatchNotificationPreferenceSchema = z.object({
  id: z.string().min(1),
  enabled: z.boolean(),
});
export type PatchNotificationPreference = z.infer<
  typeof PatchNotificationPreferenceSchema
>;
