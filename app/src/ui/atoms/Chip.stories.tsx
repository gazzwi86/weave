import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { Chip } from "./Chip";

const meta = {
  title: "Atoms/Chip",
  component: Chip,
} satisfies Meta<typeof Chip>;

export default meta;
type Story = StoryObj<typeof meta>;

/** `.echip` — entity chip in answers. */
export const Basic: Story = { args: { label: "Card payment" } };

/** `.fchip` — removable accent filter chip. */
export const Removable: Story = {
  args: { label: "kind = Process", onRemove: fn() },
};

/** Clicking the × fires onRemove. */
export const RemoveInteraction: Story = {
  args: { label: "kind = Process", onRemove: fn() },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "Remove kind = Process" }),
    );
    await expect(args.onRemove).toHaveBeenCalledOnce();
  },
};
