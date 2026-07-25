import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { BranchBanner } from "./BranchBanner";

const meta = {
  title: "Organisms/BranchBanner",
  component: BranchBanner,
  args: { proposalName: "Menu refresh Q3", onExit: fn() },
} satisfies Meta<typeof BranchBanner>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The persistent "Viewing proposal" bar shown while working on a branch. */
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent(
      "Viewing proposal: Menu refresh Q3",
    );
  },
};

/** Exit returns to main via the callback. */
export const ExitInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Exit" }));
    await expect(args.onExit).toHaveBeenCalledOnce();
  },
};
