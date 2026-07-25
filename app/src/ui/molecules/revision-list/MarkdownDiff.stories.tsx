import type { Meta, StoryObj } from "@storybook/nextjs-vite";

import { MarkdownDiff } from "./MarkdownDiff";

const meta = {
  title: "Molecules/MarkdownDiff",
  component: MarkdownDiff,
  args: {
    lines: [
      ["ctx", "## How pars are set"],
      ["del", "- Par levels are reviewed quarterly."],
      ["add", "- Par levels are reviewed monthly, and always after a menu change."],
      [
        "add",
        "- The winter menu made the quarterly cadence untenable — see Menu refresh Q3.",
      ],
    ],
  },
  decorators: [
    (Story) => (
      <div style={{ width: 560 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MarkdownDiff>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The par-levels cadence change — context, deletion, additions (mock `.md-diff`). */
export const ParCadenceDiff: Story = {};

/** Long lines scroll inside the block, never the page. */
export const LongLines: Story = {
  args: {
    lines: [
      ["ctx", "…the sheet tells you what the next 48 hours need."],
      [
        "add",
        "+ ## Why not just-in-time? Because our lead times are measured in days and our demand in weather — JIT works when supply is same-day and demand is smooth; we have neither.",
      ],
    ],
  },
};
