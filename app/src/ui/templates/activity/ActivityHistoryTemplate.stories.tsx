import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor } from "storybook/test";

import activityJson from "@seed/data/activity.json";
import type { ProvAgent } from "@ui/organisms/ledger/LedgerTable";

import { ActivityHistoryTemplate } from "./ActivityHistoryTemplate";
import type { TimelineEntry } from "./activityDerive";

/* activity.json rows already carry the 7-day axis position (day/dayFraction). */
const ENTRIES = activityJson.log as unknown as readonly TimelineEntry[];
const AGENTS = activityJson.agents as Record<string, ProvAgent>;

const TYPE_OPTIONS = [
  { value: "all", label: "All" },
  { value: "publish", label: "Publish" },
  { value: "merge", label: "Merge" },
  { value: "edit", label: "Edit" },
  { value: "ai", label: "AI draft" },
  { value: "ingest", label: "Import" },
  { value: "reasoning", label: "Reasoning" },
  { value: "interview", label: "Interview" },
  { value: "term", label: "Term" },
  { value: "member", label: "Member" },
];

const meta = {
  title: "Templates/ActivityHistoryTemplate",
  component: ActivityHistoryTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div style={{ height: "100dvh" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    entries: ENTRIES,
    totalCount: ENTRIES.length,
    agents: AGENTS,
    agentOptions: ["All agents", ...Object.keys(AGENTS)],
    typeOptions: TYPE_OPTIONS,
    filters: { agent: "All agents", type: "all", from: "2026-07-17", to: "2026-07-23" },
    onFilterChange: fn(),
    onReset: fn(),
  },
} satisfies Meta<typeof ActivityHistoryTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ledger: Story = {
  play: async ({ args, canvas, userEvent }) => {
    // The LedgerTable view renders every entry and reports filter changes.
    await expect(canvas.getByText("Published v14")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Reasoning" }));
    await expect(args.onFilterChange).toHaveBeenCalledWith(
      expect.objectContaining({ type: "reasoning" }),
    );
  },
};

export const Timeline: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name: "Timeline" }));
    await waitFor(async () => {
      await expect(canvas.getByText(/Agent swimlanes — 7 days/)).toBeVisible();
    });
    // Humans above, software agents below.
    await expect(
      canvas.getByText(/Software agents · prov:actedOnBehalfOf/),
    ).toBeVisible();
    // Clicking a block opens its provenance detail (PROV sentence).
    await userEvent.click(canvas.getByRole("button", { name: /Published v14/ }));
    await waitFor(async () => {
      await expect(canvas.getByText(/prov:wasAssociatedWith/)).toBeVisible();
    });
  },
};
