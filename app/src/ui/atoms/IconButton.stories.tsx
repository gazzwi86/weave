import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { IconButton } from "./IconButton";

const bellIcon = (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </svg>
);

const meta = {
  title: "Atoms/IconButton",
  component: IconButton,
  args: { onClick: fn(), children: bellIcon },
} satisfies Meta<typeof IconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { "aria-label": "Notifications" } };

/** `.badge-dot` — unread indicator. */
export const WithDot: Story = {
  args: { "aria-label": "Notifications", showDot: true },
};

/** `.icon-btn.open` — held-open accent state. */
export const Active: Story = { args: { "aria-label": "Notifications", active: true } };

/** 26px row-action size. */
export const Small: Story = { args: { "aria-label": "Confirm term", size: "sm" } };

export const ClickInteraction: Story = {
  args: { "aria-label": "Notifications" },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Notifications" }));
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};
