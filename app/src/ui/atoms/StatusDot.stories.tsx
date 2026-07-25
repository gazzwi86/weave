import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { StatusDot } from "./StatusDot";

const meta = {
  title: "Atoms/StatusDot",
  component: StatusDot,
} satisfies Meta<typeof StatusDot>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Accent: Story = { args: { color: "var(--color-accent)" } };

export const Success: Story = {
  args: { color: "var(--color-success)", label: "Passing" },
};

export const StratumHues: Story = {
  args: { color: "var(--color-stratum-generics)" },
  render: () => (
    <div style={{ display: "flex", gap: 8 }}>
      <StatusDot color="var(--color-stratum-generics)" label="Generics" />
      <StatusDot color="var(--color-stratum-triggers)" label="Triggers" />
      <StatusDot color="var(--color-stratum-technology)" label="Technology" />
      <StatusDot color="var(--color-stratum-data)" label="Data" />
    </div>
  ),
};

export const Large: Story = { args: { color: "var(--color-danger)", size: 12 } };
