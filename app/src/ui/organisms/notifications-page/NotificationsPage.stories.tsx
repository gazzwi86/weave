import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import notificationsJson from "@seed/data/notifications.json";
import type { IconName } from "@ui/atoms/Icon";

import {
  NotificationsPage,
  type NotificationTone,
  type PageNotification,
} from "./NotificationsPage";

/* Bellbird fixture — src/data/notifications.json plus the mock's per-row icon
   chips and hues (the JSON stores content only; presentation is per-surface). */
const PRESENTATION: Record<
  string,
  { icon: IconName; tone?: NotificationTone } | undefined
> = {
  "n-interview-kitchen-prep": { icon: "sparkles", tone: "model" },
  "n-shape-violation": { icon: "shield", tone: "danger" },
  "n-proposal-review": { icon: "git", tone: "build" },
  "n-budget-80": { icon: "gauge", tone: "warn" },
  "n-terms-unconfirmed": { icon: "book", tone: "model" },
  "n-import-staged": { icon: "upload", tone: "model" },
  "n-invite-accepted": { icon: "user", tone: "member" },
};

const NOTIFICATIONS: readonly PageNotification[] = notificationsJson.map((n) => ({
  id: n.id,
  category: n.category,
  read: n.read,
  title: n.title,
  body: n.body,
  context: n.context,
  when: n.when,
  icon: PRESENTATION[n.id]?.icon ?? "bell",
  tone: PRESENTATION[n.id]?.tone,
}));

const TABS = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "approval", label: "Approvals" },
  { id: "budget", label: "Budget" },
  { id: "system", label: "System" },
];

const meta = {
  title: "Organisms/NotificationsPage",
  component: NotificationsPage,
  args: {
    notifications: NOTIFICATIONS,
    tabs: TABS,
    onNavigate: fn(),
    onMarkAllRead: fn(),
  },
} satisfies Meta<typeof NotificationsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** All seven Bellbird rows, unread ones ahead of the two read rows. */
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("tab")).toHaveLength(5);
    await expect(
      canvas.getByText("Proposal “Menu refresh Q3” awaits your review"),
    ).toBeVisible();
    await expect(
      canvas.getByText("Shelley Hamer accepted your invite"),
    ).toBeVisible();
  },
};

/** Tabs filter: Unread hides read rows, Budget keeps only the budget alert. */
export const TabFilters: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name: "Unread" }));
    expect(canvas.queryByText("Shelley Hamer accepted your invite")).toBeNull();
    await expect(canvas.getByText("AI budget at 80%")).toBeVisible();

    await userEvent.click(canvas.getByRole("tab", { name: "Budget" }));
    await expect(canvas.getByText("AI budget at 80%")).toBeVisible();
    expect(canvas.queryByText("DatasetClassificationShape violation")).toBeNull();
  },
};

/** Clicking a row reports its id for the container to navigate + mark read. */
export const NavigateInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("AI budget at 80%"));
    await expect(args.onNavigate).toHaveBeenCalledWith("n-budget-80");
  },
};

/** Mark all read is a callback — read state lives in the data. */
export const MarkAllRead: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Mark all read" }));
    await expect(args.onMarkAllRead).toHaveBeenCalledOnce();
  },
};

/** Everything read + Unread tab → the caught-up empty state. */
export const AllCaughtUp: Story = {
  args: {
    notifications: NOTIFICATIONS.map((n) => ({ ...n, read: true })),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name: "Unread" }));
    await expect(canvas.getByText(/all caught up/)).toBeVisible();
  },
};
