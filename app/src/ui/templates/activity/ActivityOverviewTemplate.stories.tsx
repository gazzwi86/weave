import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import activityJson from "@seed/data/activity.json";
import type { ProvAgent } from "@ui/organisms/ledger/LedgerTable";

import { ActivityOverviewTemplate } from "./ActivityOverviewTemplate";
import {
  agentKind,
  deriveActivityStats,
  deriveAgentBars,
  type TimelineEntry,
} from "./activityDerive";

/* Bellbird fixture — everything displayed is DERIVED from activity.json with
   the same helpers the container uses (binding data-integrity rule). */
const AGENTS = activityJson.agents as Record<string, ProvAgent>;
const ITEMS = activityJson.log as unknown as readonly TimelineEntry[];

const meta = {
  title: "Templates/ActivityOverviewTemplate",
  component: ActivityOverviewTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div style={{ height: "100dvh" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    stats: deriveActivityStats(ITEMS, AGENTS),
    bars: deriveAgentBars(ITEMS, AGENTS),
    recent: ITEMS.slice(0, 6).map((e) => ({
      id: e.id,
      activity: e.activity,
      agent: e.agent,
      onBehalfOf: e.onBehalfOf,
      when: e.when,
      kind: agentKind(AGENTS[e.agent] ?? { initials: "?", type: "Person" }),
    })),
    onOpenHistory: fn(),
    onOpenActivity: fn(),
  },
} satisfies Meta<typeof ActivityOverviewTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    // KPIs derived from the fixture: total activity count + the agent split.
    await expect(canvas.getByText(String(ITEMS.length))).toBeVisible();
    await expect(canvas.getByText(/human · AI · MCP/)).toBeVisible();
    // Agent bars: the busiest agent renders a labelled bar row.
    const bars = deriveAgentBars(ITEMS, AGENTS);
    await expect(canvas.getByText(bars[0]?.name ?? "")).toBeVisible();
    // Recent rows deep-link into the ledger.
    await userEvent.click(canvas.getByText("Published v14"));
    await expect(args.onOpenActivity).toHaveBeenCalledWith("act-001");
    await userEvent.click(canvas.getByRole("button", { name: "Open the history" }));
    await expect(args.onOpenHistory).toHaveBeenCalled();
  },
};
