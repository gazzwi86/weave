import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { Button } from "@ui/atoms/Button";

import { ConflictCard } from "./ConflictCard";

const meta = {
  title: "Molecules/ConflictCard",
  component: ConflictCard,
  args: {
    question: "Who owns setting par levels?",
    options: [
      {
        who: "Ben Melbourne",
        claim: "Inventory owns par levels — admin sets them from usage data.",
        onSource: fn(),
      },
      {
        who: "Rod Sampera",
        claim: "Kitchen owns its own pars — admin only sanity-checks the totals.",
        onSource: fn(),
      },
    ],
    note: "Both claims stay staged — a Delphi round shows each SME the anonymised group view and their delta.",
  },
  decorators: [
    (Story) => (
      <div style={{ width: 620 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ConflictCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Two SMEs disagree — the action slot offers a Delphi round. */
export const WithDelphiAction: Story = {
  args: {
    action: <Button variant="gradient">Start a Delphi round</Button>,
  },
};

/** After the round is sent, the action slot carries the resolved state. */
export const DelphiSent: Story = {
  args: {
    action: (
      <span className="text-sm" style={{ color: "var(--color-success)" }}>
        ✓ Delphi round 2 sent to both SMEs
      </span>
    ),
  },
};

/** Each option's source link jumps to its own utterance. */
export const SourceInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    const links = canvas.getAllByText("↳ source utterance");
    await userEvent.click(links[1]);
    await expect(args.options[1].onSource).toHaveBeenCalledOnce();
    await expect(args.options[0].onSource).not.toHaveBeenCalled();
  },
};
