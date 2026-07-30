import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { DriverCard } from "./DriverCard";

/* Bellbird's company-level constraints/drivers (src/data/graph.json nodes +
   their influences/realizes edges). */
const technology = "var(--color-stratum-technology)";
const triggers = "var(--color-stratum-triggers)";
const data = "var(--color-stratum-data)";

const meta = {
  title: "Molecules/DriverCard",
  component: DriverCard,
  args: {
    name: "PCI-DSS compliance",
    kind: "Constraint",
    description:
      "Card data never touches our own servers — every payment path stays inside Square’s certified scope.",
    linkGroups: [
      {
        connector: "dictates",
        entities: [
          { name: "Square POS", color: technology },
          { name: "Payments API", color: technology },
          { name: "card_pan", color: data },
        ],
      },
    ],
    iri: "bellbird:constraint/pci-dss-compliance",
    steward: "Matty Young",
    onView: fn(),
    onEdit: fn(),
    onDelete: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 620 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DriverCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A constraint that dictates the technology and data under it. */
export const Constraint: Story = {};

/** A driver influences rather than dictates — and can be realized by entities. */
export const Driver: Story = {
  args: {
    name: "Loyalty growth initiative",
    kind: "Driver",
    description:
      "Grow repeat visits through the loyalty program — the ambition behind the loyalty platform and ledger.",
    linkGroups: [
      {
        connector: "influences",
        entities: [
          { name: "Salesforce CRM", color: technology },
          { name: "Customers", color: data },
        ],
      },
      {
        connector: "realized by",
        entities: [{ name: "Accrue loyalty points", color: triggers }],
      },
    ],
    iri: "bellbird:constraint/loyalty-growth",
    steward: "Jordan Barnard",
  },
};

/** Minimal card — no description, links or footer yet. */
export const Bare: Story = {
  args: {
    name: "Food safety 3.2.2A",
    kind: "Constraint",
    description: undefined,
    linkGroups: [],
    iri: undefined,
    steward: undefined,
    onView: undefined,
  },
};

/** View, edit and delete callbacks — actions always visible. */
export const Interactions: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "View on canvas" }));
    await expect(args.onView).toHaveBeenCalledTimes(1);
    await userEvent.click(
      canvas.getByRole("button", { name: "Edit PCI-DSS compliance" }),
    );
    await expect(args.onEdit).toHaveBeenCalledTimes(1);
    await userEvent.click(
      canvas.getByRole("button", { name: "Delete PCI-DSS compliance" }),
    );
    await expect(args.onDelete).toHaveBeenCalledTimes(1);
  },
};
