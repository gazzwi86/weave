import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { ConfidenceBar } from "./ConfidenceBar";

const meta = {
  title: "Atoms/ConfidenceBar",
  component: ConfidenceBar,
  decorators: [(Story) => <div style={{ width: 200 }}>{Story()}</div>],
} satisfies Meta<typeof ConfidenceBar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** ≥ 90 — success fill. */
export const High: Story = { args: { value: 96 } };

/** 70–89 — warn fill. */
export const Medium: Story = { args: { value: 78 } };

/** `< 70` — danger fill and the "low confidence" callout. */
export const Low: Story = { args: { value: 55 } };
