import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { KpiRow } from "./KpiRow";
import { StatCard } from "./StatCard";

const meta = {
  title: "Molecules/KpiRow",
  component: KpiRow,
  args: { children: null },
} satisfies Meta<typeof KpiRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Rules screen 3-up row. */
export const ThreeUp: Story = {
  render: () => (
    <KpiRow>
      <StatCard value="18" label="active rules (shapes)" />
      <StatCard value="3" label="violations — block saves" accent="bad" />
      <StatCard value="7" label="warnings — reported only" accent="warn" />
    </KpiRow>
  ),
};

/** The Activity overview 4-up row. */
export const FourUp: Story = {
  render: () => (
    <KpiRow columns={4}>
      <StatCard value="148" label="activities · 7d" />
      <StatCard value="61 · 87" label="human · AI" />
      <StatCard value="24" label="entities touched" />
      <StatCard value="5" label="proposals merged" accent="ok" />
    </KpiRow>
  ),
};
