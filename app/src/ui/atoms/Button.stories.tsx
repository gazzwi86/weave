import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { Button } from "./Button";

const meta = {
  title: "Atoms/Button",
  component: Button,
  args: { onClick: fn() },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

/** `.btn-grad` — primary call to action. */
export const Gradient: Story = {
  args: { variant: "gradient", size: "md", children: "Start a change proposal" },
};

/** `.ghost-btn` — the mock's workhorse secondary button. */
export const Ghost: Story = {
  args: { variant: "ghost", children: "Mark all read" },
};

/** `.btn-line` — raised alternative used beside gradient buttons. */
export const Line: Story = {
  args: { variant: "line", size: "md", children: "View on canvas" },
};

export const Disabled: Story = {
  args: { variant: "gradient", size: "md", disabled: true, children: "Publish v15" },
};

/** Interaction test: clicking fires onClick exactly once. */
export const ClickInteraction: Story = {
  args: { variant: "gradient", size: "md", children: "Publish v15" },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Publish v15" }));
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};
