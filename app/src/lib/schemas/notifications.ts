import { z } from "zod";

export const NotificationSchema = z.object({
  id: z.string(),
  category: z.enum(["approval", "budget", "system"]),
  read: z.boolean(),
  title: z.string(),
  body: z.string(),
  context: z.string().describe("Where it came from, e.g. 'Governance · Rules'"),
  when: z.string(),
  link: z
    .object({
      section: z.string(),
      sub: z.string(),
      tab: z.string().optional(),
    })
    .describe("In-app navigation target — every notification links to a real UI"),
});
export type Notification = z.infer<typeof NotificationSchema>;

export const NotificationsResponseSchema = z.object({
  items: z.array(NotificationSchema),
  unread: z.number().int().describe("Derived: count of items where read=false"),
});
export type NotificationsResponse = z.infer<typeof NotificationsResponseSchema>;

/**
 * PATCH /api/v1/notifications/\{id\} body — mark read only, never un-read: the
 * page (NotificationsPage.tsx) never offers marking a notification unread again.
 */
export const MarkNotificationReadSchema = z.object({ read: z.literal(true) });
export type MarkNotificationRead = z.infer<typeof MarkNotificationReadSchema>;
