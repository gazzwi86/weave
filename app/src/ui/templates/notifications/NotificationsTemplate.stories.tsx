import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import notificationsJson from "@seed/data/notifications.json";
import type { IconName } from "@ui/atoms/Icon";

import {
  NotificationsTemplate,
  type NotificationRow,
  type NotificationTone,
} from "./NotificationsTemplate";

/* Bellbird fixture — src/data/notifications.json + the mock's per-row icon
   chips and hues (the JSON stores content only; presentation is per-surface). */
const PRESENTATION: Record<
  string,
  { icon: IconName; tone?: NotificationTone } | undefined
> = {
  "n-interview-kitchen-prep": { icon: "msg", tone: "model" },
  "n-shape-violation": { icon: "shield", tone: "danger" },
  "n-proposal-review": { icon: "git", tone: "build" },
  "n-budget-80": { icon: "gauge", tone: "warn" },
  "n-terms-unconfirmed": { icon: "book", tone: "model" },
  "n-import-staged": { icon: "upload", tone: "model" },
  "n-invite-accepted": { icon: "user", tone: "member" },
};

const NOTIFICATIONS: readonly NotificationRow[] = notificationsJson.map((n) => ({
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

const meta = {
  title: "Templates/NotificationsTemplate",
  component: NotificationsTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div style={{ height: "100dvh" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    notifications: NOTIFICATIONS,
    onNavigate: fn(),
    onMarkAllRead: fn(),
  },
} satisfies Meta<typeof NotificationsTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByRole("heading", { name: "Notifications" })).toBeVisible();
    await userEvent.click(canvas.getByText("AI budget at 80%"));
    await expect(args.onNavigate).toHaveBeenCalledWith("n-budget-80");
    await userEvent.click(canvas.getByRole("button", { name: "Mark all read" }));
    await expect(args.onMarkAllRead).toHaveBeenCalled();
  },
};

export const UnreadTab: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name: "Unread" }));
    expect(canvas.queryByText("Shelley Hamer accepted your invite")).toBeNull();
    await expect(canvas.getByText("AI budget at 80%")).toBeVisible();
  },
};
