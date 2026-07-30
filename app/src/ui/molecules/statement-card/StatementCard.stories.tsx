import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { StatementCard } from "./StatementCard";

/* Bellbird governance statements (src/data/governance.json). */
const meta = {
  title: "Molecules/StatementCard",
  component: StatementCard,
  args: {
    name: "PAN masking",
    document: "PCI-DSS SAQ-A",
    section: "§3.4",
    quote: "The PAN MUST be rendered unreadable anywhere it is stored or displayed.",
    rfc: "MUST",
    enforcedBy: "CardDataShape",
    onOpenShape: fn(),
    onCompile: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 560 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof StatementCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A MUST statement compiled to SHACL — the enforcing shape is one click away. */
export const Enforced: Story = {};

/** Recorded only — the sentence is sourced but not machine-checked yet. */
export const RecordedOnly: Story = {
  args: {
    name: "Temperature log retention",
    document: "Food Safety Manual v2",
    section: "§2.3",
    quote: "Temperature logs MUST be retained for a minimum of three months.",
    enforcedBy: undefined,
  },
};

/** SHOULD maps to Warning severity — amber RFC badge. */
export const ShouldStatement: Story = {
  args: {
    name: "Allergen availability",
    document: "Food Safety Manual v2",
    section: "§4.1",
    quote:
      "Allergen information SHOULD be linked and reviewed for every menu item at each menu change.",
    rfc: "SHOULD",
    enforcedBy: "AllergenMatrixShape",
  },
};

/** Recorded-only brand statement — SHOULD, with the compile affordance. */
export const BrandStatement: Story = {
  args: {
    name: "Tone of voice",
    document: "Brand Guidelines v3",
    section: "§1.1",
    quote:
      "The brand voice SHOULD sound like a knowledgeable friend — warm, direct, never fussy.",
    rfc: "SHOULD",
    enforcedBy: undefined,
  },
};

/** Enforced-by opens the shape; recorded-only compiles a draft rule. */
export const Interactions: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: /Enforced by CardDataShape/ }),
    );
    await expect(args.onOpenShape).toHaveBeenCalledTimes(1);
  },
};

/** The compile action fires for recorded-only statements. */
export const CompileInteraction: Story = {
  args: { enforcedBy: undefined },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByText(/Recorded only/)).toBeInTheDocument();
    await userEvent.click(
      canvas.getByRole("button", { name: /Compile to rule with AI/ }),
    );
    await expect(args.onCompile).toHaveBeenCalledTimes(1);
  },
};
