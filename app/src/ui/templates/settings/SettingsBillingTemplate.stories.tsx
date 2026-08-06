import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, within } from "storybook/test";

import { SettingsBillingTemplate } from "./SettingsBillingTemplate";

// Not from the seed any more: spend and the usage rollups are DERIVED from the
// `ai_call` ledger (0022), and a seeded deployment has made no calls, so the
// honest fixture for a page-with-numbers story is a local one.
const USAGE = {
  model: [
    { group: "claude-fable-5", tokens: 840_000, runs: 180 },
    { group: "claude-haiku-4-5", tokens: 400_000, runs: 132 },
  ],
  provider: [{ group: "Anthropic", tokens: 1_240_000, runs: 312 }],
  tier: [
    { group: "high", tokens: 840_000, runs: 180 },
    { group: "fast", tokens: 400_000, runs: 132 },
  ],
};

const meta = {
  title: "Templates/Settings/SettingsBillingTemplate",
  component: SettingsBillingTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div style={{ height: "100dvh" }}>
        <Story />
      </div>
    ),
  ],
  args: { spendUsd: 400, usage30d: USAGE },
} satisfies Meta<typeof SettingsBillingTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    // KPIs are derived sums over the usage rows: 1.24M tokens / 312 runs / $400 spent.
    await expect(canvas.getByText("1.24M")).toBeVisible();
    await expect(canvas.getByText("312")).toBeVisible();
    await expect(canvas.getByText("$400.00")).toBeVisible();
    await expect(canvas.getByText("claude-fable-5")).toBeVisible();
    // Regroup by provider.
    await userEvent.click(canvas.getByRole("button", { name: "Provider" }));
    await expect(canvas.getByText("Anthropic")).toBeVisible();
    expect(canvas.queryByText("claude-fable-5")).toBeNull();
  },
};
