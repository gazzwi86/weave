import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { FrontmatterPanel } from "./FrontmatterPanel";

const meta = {
  title: "Molecules/FrontmatterPanel",
  component: FrontmatterPanel,
  args: {
    type: "capability-note",
    title: "Par levels — why they exist",
    resources: [
      { id: "cap-inventory", label: "Inventory", color: "var(--color-kind-capability)" },
      { id: "art-par", label: "PAR sheet", color: "var(--color-kind-dataasset)" },
      {
        id: "ev-stock",
        label: "Stock below threshold",
        color: "var(--color-kind-event)",
      },
    ],
    tags: ["inventory", "rationale"],
    revisedBy: "Ben Melbourne",
    revisedWhen: "2d ago",
    onEntity: fn(),
    onEdit: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 290 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof FrontmatterPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The par-levels page frontmatter — type, resources, tags, PROV line. */
export const ParLevelsFrontmatter: Story = {};

/** A company page about the business itself — no resource entities. */
export const NoResources: Story = {
  args: {
    type: "company-note",
    title: "Why Bellbird exists",
    resources: [],
    tags: ["origin", "brand"],
    revisedBy: "Gareth Williams",
    revisedWhen: "2w ago",
    onEdit: undefined,
  },
};

/** Entity chips open in Explore; Edit fires the edit callback. */
export const ChipAndEditInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("PAR sheet"));
    await expect(args.onEntity).toHaveBeenCalledWith("art-par");
    await userEvent.click(canvas.getByRole("button", { name: "Edit" }));
    await expect(args.onEdit).toHaveBeenCalledOnce();
  },
};
