import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { ChatInput } from "./ChatInput";

const meta = {
  title: "Molecules/Chat/ChatInput",
  component: ChatInput,
  args: {
    onSubmit: fn(),
    placeholder: "Answer as Jordan… (press Enter to send)",
    label: "Interview answer",
  },
  decorators: [
    (Story) => (
      <div style={{ width: 420 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ChatInput>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The pill input bar with gradient send button (mock `.cp-input` + `.ask-go`). */
export const Default: Story = {};

/** Disabled while the assistant is responding. */
export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox")).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled();
  },
};

/** Enter submits the trimmed text and clears the field; empty submits are ignored. */
export const SubmitInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    const input = canvas.getByRole("textbox");
    // Empty submit → ignored
    await userEvent.click(canvas.getByRole("button", { name: "Send" }));
    await expect(args.onSubmit).not.toHaveBeenCalled();
    // Enter submits and clears
    await userEvent.type(input, "  Counts first, then knife work.  {enter}");
    await expect(args.onSubmit).toHaveBeenCalledWith("Counts first, then knife work.");
    await expect(input).toHaveValue("");
  },
};
