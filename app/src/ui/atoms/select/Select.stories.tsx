import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect } from "storybook/test";

import { Select } from "./Select";

const options = (
  <>
    <option value="">— none —</option>
    <option value="espresso">Espresso drinks</option>
    <option value="milk">Milk drinks</option>
  </>
);

const meta = {
  title: "Atoms/Select",
  component: Select,
  args: { children: options },
} satisfies Meta<typeof Select>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { label: "Broader" } };

export const WithHelper: Story = {
  args: {
    label: "Broader",
    helperText: "The wider concept this term sits under.",
  },
};

export const WithError: Story = {
  args: { label: "Kind", error: "Pick a kind before saving." },
};

export const Disabled: Story = {
  args: { label: "Kind", disabled: true },
};

export const KeyboardSelect: Story = {
  args: { label: "Broader" },
  play: async ({ canvas, userEvent }) => {
    const select = canvas.getByRole("combobox", { name: "Broader" });
    await userEvent.selectOptions(select, "espresso");
    await expect(select).toHaveValue("espresso");
  },
};
