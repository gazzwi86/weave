import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { RevisionList } from "./RevisionList";
import type { Revision } from "./RevisionList";

/* The par-levels page revision chain from the mock (WIKI revs). */
const parLevelsRevisions: Revision[] = [
  {
    who: "Ben Melbourne",
    when: "2d ago",
    summary: "Tightened the review cadence — monthly, and always after a menu change",
    diff: [
      ["ctx", "## How pars are set"],
      ["del", "- Par levels are reviewed quarterly."],
      ["add", "- Par levels are reviewed monthly, and always after a menu change."],
      [
        "add",
        "- The winter menu made the quarterly cadence untenable — see Menu refresh Q3.",
      ],
    ],
  },
  {
    who: "Shelley Hamer",
    when: "Jul 14",
    summary: "Added the “why not just-in-time” section after the barista-team question",
    diff: [
      ["ctx", "…the sheet tells you what the next 48 hours need."],
      ["add", "+ ## Why not just-in-time?"],
      ["add", "+ Because our lead times are measured in days and our demand in weather."],
    ],
  },
  {
    who: "Ben Melbourne",
    when: "Jul 08",
    summary: "Page created from the old laminated PAR explainer",
  },
];

const meta = {
  title: "Molecules/RevisionList",
  component: RevisionList,
  args: {
    revisions: parLevelsRevisions,
    onViewDiff: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 560 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof RevisionList>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The par-levels PROV chain, newest first — creation row has no diff. */
export const ParLevelsHistory: Story = {};

/** "View markdown diff" toggles the inline diff and reports the index. */
export const ViewDiffInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    const buttons = canvas.getAllByRole("button", { name: "View markdown diff" });
    await expect(buttons).toHaveLength(2); // creation row has none
    await userEvent.click(buttons[0]);
    await expect(args.onViewDiff).toHaveBeenCalledWith(0);
    await expect(canvas.getByText("- Par levels are reviewed quarterly.")).toBeVisible();
    // Toggle back off
    await userEvent.click(canvas.getByRole("button", { name: "Hide markdown diff" }));
    await expect(
      canvas.queryByText("- Par levels are reviewed quarterly."),
    ).not.toBeInTheDocument();
  },
};
