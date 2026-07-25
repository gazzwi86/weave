import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { Skeleton } from "./Skeleton";

const meta = {
  title: "Atoms/Skeleton",
  component: Skeleton,
} satisfies Meta<typeof Skeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Line: Story = { args: { width: 240 } };

export const Block: Story = { args: { width: 240, height: 64 } };

export const TextBlock: Story = {
  render: () => (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, width: 260 }}>
      <Skeleton width="60%" />
      <Skeleton />
      <Skeleton width="80%" />
    </div>
  ),
};
