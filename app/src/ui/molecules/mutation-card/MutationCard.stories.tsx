import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { MutationCard } from "./MutationCard";

/* Bellbird's Import queue — staged from supplier-price-list.xlsx (mock MUTS). */
const evidence = (
  <pre className="whitespace-pre-wrap rounded-md bg-overlay p-2.5 font-mono text-xs text-text-muted">
    {
      "Sheet “Suppliers” · row 2\n\nSupplier          Portal\nBidfood           portal.bidfood.com.au\nAccount BB-20441  Rep: Danielle M."
    }
  </pre>
);

const meta = {
  title: "Molecules/MutationCard",
  component: MutationCard,
  args: {
    type: "ADD entity",
    title: "Add Component: Bidfood supplier portal",
    confidence: 92,
    onSelect: fn(),
    onApprove: fn(),
    onReject: fn(),
    onEdit: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 460 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MutationCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A staged ADD from the supplier price-list import, awaiting a decision. */
export const AddEntity: Story = {};

/** Link mutations reuse the ADD look — `ADD link` chip. */
export const AddLink: Story = {
  args: {
    type: "ADD link",
    title: "Link: Supplier price list —Composed-of→ 14 fields",
    confidence: 91,
  },
};

/** Low-confidence UPDATE — amber chip, danger bar and the low-confidence note. */
export const LowConfidenceUpdate: Story = {
  args: {
    type: "UPDATE",
    title: "Update: Par level definition",
    confidence: 61,
  },
};

/** Wiki-page changes ride the same grammar — accent PAGE chip. */
export const PageChange: Story = {
  args: {
    type: "PAGE",
    title: "Draft wiki page: Supplier management",
    confidence: 84,
  },
};

/** Staged by a connector scan, not a file — the "via X" chip. */
export const ViaConnector: Story = {
  args: {
    type: "ADD entity",
    title: "Add Constraint: SOC 2 access reviews",
    confidence: 88,
    via: "Vanta",
  },
};

/** Selected card showing its source evidence (prov:wasDerivedFrom). */
export const SelectedWithEvidence: Story = {
  args: { selected: true, evidence },
};

/** Approved and rejected states dim the card and tint its border. */
export const Decided: Story = {
  render: (args) => (
    <div style={{ display: "grid", gap: 8 }}>
      <MutationCard {...args} decision="approved" />
      <MutationCard
        {...args}
        decision="rejected"
        type="UPDATE"
        title="Update: Par level definition"
        confidence={61}
      />
    </div>
  ),
};

/** Card click selects; action buttons decide without selecting. */
export const Interactions: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Add Component/ }));
    await expect(args.onSelect).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole("button", { name: "Approve" }));
    await expect(args.onApprove).toHaveBeenCalledTimes(1);
    await expect(args.onSelect).toHaveBeenCalledTimes(1); // stopPropagation held
    await userEvent.click(canvas.getByRole("button", { name: "Reject" }));
    await expect(args.onReject).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole("button", { name: "Edit" }));
    await expect(args.onEdit).toHaveBeenCalledTimes(1);
  },
};
