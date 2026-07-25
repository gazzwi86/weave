import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect } from "storybook/test";

import { Tooltip } from "./Tooltip";

const meta = {
  title: "Atoms/Tooltip",
  component: Tooltip,
  decorators: [(Story) => <div style={{ padding: "24px 160px" }}>{Story()}</div>],
} satisfies Meta<typeof Tooltip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    title: "Model health",
    children:
      "A quick pulse on the ontology: rule failures, unconfirmed terms and stale entities, so you can see drift before it bites.",
  },
};

export const WithHow: Story = {
  args: {
    title: "Tokens",
    children: "Tokens are the meter for AI usage — roughly ¾ of a word each.",
    how: "Caps cascade Company → Domain → Project; the tighter value wins.",
  },
};

export const Upward: Story = {
  args: {
    title: "Legend & filters",
    children: "Click a kind to dim everything else on the canvas.",
    up: true,
  },
};

/** Keyboard: focusing the "?" reveals the popover (focus-within). */
export const FocusInteraction: Story = {
  args: { title: "Model health", children: "A quick pulse on the ontology." },
  play: async ({ canvas, userEvent }) => {
    const btn = canvas.getByRole("button", { name: /Model health/ });
    await userEvent.tab();
    await expect(btn).toHaveFocus();
    await expect(canvas.getByRole("tooltip")).toBeVisible();
  },
};
