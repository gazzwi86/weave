import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { ClaimCard } from "./ClaimCard";

/* Stand-in for the typed-mutation chip (owned by the mutation-card agent). */
const MutationChip = ({
  tag,
  label,
}: Readonly<{ tag: "ADD" | "MOD"; label: string }>) => (
  <>
    <span
      className="rounded-sm px-1.5 font-mono text-2xs font-bold tracking-[0.04em]"
      style={{
        color: tag === "ADD" ? "var(--color-success)" : "var(--color-warn)",
        background: tag === "ADD" ? "rgb(16 185 129 / 0.12)" : "rgb(245 158 11 / 0.12)",
      }}
    >
      {tag}
    </span>
    <span className="text-sm text-text-muted">{label}</span>
  </>
);

const meta = {
  title: "Molecules/ClaimCard",
  component: ClaimCard,
  args: {
    text: "Par levels are reviewed monthly, and always after a menu change.",
    confidence: 95,
    technique: "Teach-back",
    onSource: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 560 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ClaimCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A confirmed teach-back claim with its staged model change. */
export const WithMutation: Story = {
  args: {
    mutation: <MutationChip tag="MOD" label="Par level (term) — review cadence" />,
  },
};

/** Narrative material headed for the wiki instead of the model. */
export const WikiDraftClaim: Story = {
  args: {
    text: "High-perish items get pars set deliberately low — an occasional sell-out is the system working.",
    confidence: 88,
    technique: "Critical incident",
  },
};

/** Lower-confidence claim — the ConfidenceBar flags it below 70. */
export const LowConfidence: Story = {
  args: {
    text: "The below-par event should also notify the shift lead, not just purchasing.",
    confidence: 64,
    technique: "Critical incident",
    mutation: (
      <MutationChip tag="MOD" label="Stock below threshold — notify Shift lead" />
    ),
  },
};

/** The source-utterance link jumps to the words the claim came from. */
export const SourceInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("↳ source utterance"));
    await expect(args.onSource).toHaveBeenCalledOnce();
  },
};
