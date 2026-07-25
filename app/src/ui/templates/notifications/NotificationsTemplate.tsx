"use client";

import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import {
  NotificationsPage,
  type PageNotification,
} from "@ui/organisms/notifications-page/NotificationsPage";

/* Containers may not import atoms/organisms — these types are this template's API. */
export type {
  PageNotification as NotificationRow,
  NotificationTone,
} from "@ui/organisms/notifications-page/NotificationsPage";
export type { IconName as NotificationIconName } from "@ui/atoms/Icon";

/**
 * NotificationsTemplate — the mock's `#sub-notifications` page: eyebrow/title/
 * sub + the NotificationsPage organism (tabs, mark-all-read, navigating rows).
 * Read state lives in the data; the container marks rows read on navigate.
 */
export interface NotificationsTemplateProps {
  notifications: readonly PageNotification[];
  onNavigate: (id: string) => void;
  onMarkAllRead: () => void;
}

/** The mock's tab set — All/Unread built-in filters + the three categories. */
const TABS = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "approval", label: "Approvals" },
  { id: "budget", label: "Budget" },
  { id: "system", label: "System" },
];

export function NotificationsTemplate({
  notifications,
  onNavigate,
  onMarkAllRead,
}: Readonly<NotificationsTemplateProps>) {
  return (
    <main className="h-full overflow-y-auto bg-bg px-6 py-6 pb-8">
      <div className="mx-auto max-w-[760px]">
        <PageHeader
          eyebrow="Notifications"
          title="Notifications"
          sub="Approvals, budget alerts and automation outcomes — everything Weave needs you to see."
        />
        <NotificationsPage
          notifications={notifications}
          tabs={TABS}
          onNavigate={onNavigate}
          onMarkAllRead={onMarkAllRead}
        />
      </div>
    </main>
  );
}
