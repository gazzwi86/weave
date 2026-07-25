import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { Toggle } from "./Toggle";

const meta = {
  title: "Atoms/Toggle",
  component: Toggle,
  args: { onChange: fn() },
} satisfies Meta<typeof Toggle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Off: Story = { args: { checked: false, label: "Provenance trails" } };

export const On: Story = { args: { checked: true, label: "Constraints & drivers" } };

export const Disabled: Story = {
  args: { checked: false, label: "Version diff", disabled: true },
};

/** No visible label — aria-label carries the name. */
export const Unlabelled: Story = {
  args: { checked: true, "aria-label": "Impact of selection" },
};

/** Clicking the switch reports the flipped value. */
export const ToggleInteraction: Story = {
  args: { checked: false, label: "Provenance trails" },
  play: async ({ args, canvas, userEvent }) => {
    const sw = canvas.getByRole("switch", { name: "Provenance trails" });
    await expect(sw).toHaveAttribute("aria-checked", "false");
    await userEvent.click(sw);
    await expect(args.onChange).toHaveBeenCalledWith(true);
  },
};
