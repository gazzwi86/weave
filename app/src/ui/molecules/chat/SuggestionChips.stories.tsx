import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { SuggestionChips } from "./SuggestionChips";

const meta = {
  title: "Molecules/Chat/SuggestionChips",
  component: SuggestionChips,
  args: {
    suggestions: [
      "Which entities have no wiki page?",
      "Draft a rule from this page",
      "Add a task after Order placed",
    ],
    onPick: fn(),
  },
} satisfies Meta<typeof SuggestionChips>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The assistant's context suggestions on the wiki surface (mock `.cp-chips`). */
export const WikiSuggestions: Story = {};

/** Clicking a chip reports its text. */
export const PickInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("Draft a rule from this page"));
    await expect(args.onPick).toHaveBeenCalledWith("Draft a rule from this page");
  },
};
