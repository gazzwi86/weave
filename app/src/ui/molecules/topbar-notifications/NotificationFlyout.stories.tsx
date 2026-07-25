import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { NotificationFlyout } from "./NotificationFlyout";

const meta = {
  title: "Molecules/NotificationFlyout",
  component: NotificationFlyout,
  args: {
    groups: [
      {
        label: "Today",
        items: [
          {
            id: "shape-violation",
            icon: "shield",
            tone: "danger",
            title: "DatasetClassificationShape violation",
            body: "staff dataset has no data classification.",
            when: "1 h ago",
            read: false,
          },
          {
            id: "budget-80",
            icon: "gauge",
            tone: "warn",
            title: "AI budget at 80%",
            body: "$400 of $500 used this month.",
            when: "3 h ago",
            read: false,
          },
        ],
      },
      {
        label: "Yesterday",
        items: [
          {
            id: "glossary-terms",
            icon: "book",
            tone: "accent",
            title: "3 glossary terms awaiting confirmation",
            body: "drafted from the graph by the Weave agent.",
            when: "Yesterday, 16:40",
            read: true,
          },
        ],
      },
    ],
    onNavigate: fn(),
    onViewAll: fn(),
    onMarkAllRead: fn(),
    onClose: fn(),
  },
} satisfies Meta<typeof NotificationFlyout>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Header and footer actions fire their callbacks. */
export const HeaderActions: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Mark all read" }));
    await expect(args.onMarkAllRead).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "View all notifications" }));
    await expect(args.onViewAll).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Close" }));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};
