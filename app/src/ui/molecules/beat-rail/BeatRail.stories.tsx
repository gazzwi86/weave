import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect } from "storybook/test";

import { BeatRail } from "./BeatRail";

/* The mock's kitchen-prep session skeleton (technique = laddering). */
const ladderingBeats = ["Consent", "Concrete anchor", "Laddering loop", "Teach-back"];

const meta = {
  title: "Molecules/BeatRail",
  component: BeatRail,
  args: { beats: ladderingBeats, current: 2 },
} satisfies Meta<typeof BeatRail>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Mid-session — consent and anchor done, laddering loop live. */
export const MidSession: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/✓ Consent/)).toBeInTheDocument();
    const current = canvas.getByText(/Laddering loop · now/);
    await expect(current).toHaveAttribute("aria-current", "step");
    await expect(canvas.getByText("Teach-back")).not.toHaveAttribute("aria-current");
  },
};

/** Session opening — everything ahead. */
export const AtConsent: Story = {
  args: { current: 0 },
};

/** Wrap-up — the teach-back close is live. */
export const AtTeachBack: Story = {
  args: { current: 3 },
};

/** Complete — every beat done (current past the end). */
export const Complete: Story = {
  args: { current: 4 },
};

/** A different technique skeleton — pre-mortem for risk elicitation. */
export const PreMortemBeats: Story = {
  args: {
    beats: ["Consent", "Failure story", "Cause ranking", "Teach-back"],
    current: 1,
  },
};
