import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import activityJson from "@seed/data/activity.json";

import { ActivityRunsTemplate } from "./ActivityRunsTemplate";
import { deriveRuns } from "./activityDerive";

/* Runs ARE the ledger's reasoning activities — derived, never a second list. */
const RUNS = deriveRuns(activityJson.log);

const meta = {
  title: "Templates/ActivityRunsTemplate",
  component: ActivityRunsTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div style={{ height: "100dvh" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    runs: RUNS,
    latestScope: RUNS[0]?.scope,
    onOpenInsights: fn(),
  },
} satisfies Meta<typeof ActivityRunsTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    // KPIs are sums over the derived runs.
    const total = RUNS.reduce((s, r) => s + r.inferred, 0);
    await expect(canvas.getByText(`+${String(total)}`)).toBeVisible();
    await expect(canvas.getByText("corpus advisor")).toBeVisible();
    // Rows and the header button both open Insights.
    await userEvent.click(canvas.getAllByText(/Review →/)[0]);
    await expect(args.onOpenInsights).toHaveBeenCalled();
  },
};

export const Empty: Story = {
  args: { runs: [], latestScope: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("No advisor runs in this window.")).toBeVisible();
  },
};
