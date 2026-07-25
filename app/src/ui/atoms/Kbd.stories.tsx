import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { Kbd } from "./Kbd";

const meta = {
  title: "Atoms/Kbd",
  component: Kbd,
} satisfies Meta<typeof Kbd>;

export default meta;
type Story = StoryObj<typeof meta>;

export const CommandK: Story = { args: { children: "⌘K" } };

export const Escape: Story = { args: { children: "Esc" } };
