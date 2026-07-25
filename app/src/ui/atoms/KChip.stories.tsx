import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { KChip } from "./KChip";

const meta = {
  title: "Atoms/KChip",
  component: KChip,
  args: { onClick: fn() },
} satisfies Meta<typeof KChip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { label: "Publish" } };

/** `.kchip.on` — active facet. */
export const Active: Story = {
  args: { label: "All", active: true, dotColor: "var(--color-accent)" },
};

/** `.kchip.off` — filtered out. */
export const Dimmed: Story = { args: { label: "Import", dimmed: true } };

/** Stratum dot + count, as on the Instances facet bar. */
export const WithDotAndCount: Story = {
  args: { label: "Data", dotColor: "var(--color-stratum-data)", count: 12 },
};

/** Click fires onClick; active state is exposed as aria-pressed. */
export const ClickInteraction: Story = {
  args: { label: "Merge", active: true },
  play: async ({ args, canvas, userEvent }) => {
    const chip = canvas.getByRole("button", { name: "Merge" });
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(chip);
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};
