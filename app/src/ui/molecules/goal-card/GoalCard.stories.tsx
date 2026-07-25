import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { GoalCard } from "./GoalCard";
import type { EntityRef } from "./chips";

/* Bellbird's goals (mock GOALS on the Goals & drivers page). */
const generics = "var(--color-stratum-generics)";
const technology = "var(--color-stratum-technology)";
const data = "var(--color-stratum-data)";

const loyaltyLinks: EntityRef[] = [
  { name: "Loyalty growth initiative", color: generics },
  { name: "Loyalty platform", color: technology },
  { name: "Loyalty ledger", color: data },
];

const meta = {
  title: "Molecules/GoalCard",
  component: GoalCard,
  args: {
    name: "5,000 loyalty members by Q4",
    measure: "active members in the loyalty ledger ≥ 5,000",
    links: loyaltyLinks,
    onEdit: fn(),
    onDelete: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 480 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof GoalCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A measurable goal linked to its driver and the entities that realize it. */
export const LoyaltyGoal: Story = {};

/** No measure line, no driver — just capability links. */
export const WastageGoal: Story = {
  args: {
    name: "Wastage under 4% of food cost",
    measure: "weekly wastage log ÷ food cost < 4%",
    links: [
      { name: "Inventory", color: generics },
      { name: "MarketMan", color: technology },
    ],
  },
};

/** A goal with nothing linked yet. */
export const Unlinked: Story = {
  args: { name: "Open the second site", measure: undefined, links: [] },
};

/** Edit and delete are always visible — no hover needed. */
export const EditDelete: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "Edit goal 5,000 loyalty members by Q4" }),
    );
    await expect(args.onEdit).toHaveBeenCalledTimes(1);
    await userEvent.click(
      canvas.getByRole("button", { name: "Delete goal 5,000 loyalty members by Q4" }),
    );
    await expect(args.onDelete).toHaveBeenCalledTimes(1);
  },
};
