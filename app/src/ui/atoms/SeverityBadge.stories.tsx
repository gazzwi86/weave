import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { SeverityBadge } from "./SeverityBadge";

const meta = {
  title: "Atoms/SeverityBadge",
  component: SeverityBadge,
} satisfies Meta<typeof SeverityBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Violation: Story = { args: { severity: "violation" } };

export const Warning: Story = { args: { severity: "warning" } };

export const Info: Story = { args: { severity: "info" } };

export const AllSeverities: Story = {
  args: { severity: "violation" },
  render: () => (
    <div style={{ display: "flex", gap: 8 }}>
      <SeverityBadge severity="violation" />
      <SeverityBadge severity="warning" />
      <SeverityBadge severity="info" />
      <SeverityBadge severity="critical" />
      <SeverityBadge severity="normal" />
    </div>
  ),
};
