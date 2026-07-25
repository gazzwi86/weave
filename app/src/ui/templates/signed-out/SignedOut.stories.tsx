import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor } from "storybook/test";

import { SignedOut } from "./SignedOut";

const meta = {
  title: "Templates/SignedOut",
  component: SignedOut,
  parameters: { layout: "fullscreen" },
  args: {
    workspaceName: "Bellbird Coffee",
    onSignIn: fn(),
  },
} satisfies Meta<typeof SignedOut>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The wave4b `.signout-screen` — glass card, Weave mark, gradient sign-in. */
export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    // waitFor: the fade/pop entrance animations start at opacity 0
    await waitFor(() => expect(canvas.getByText(/You’re signed out/)).toBeVisible());
    await userEvent.click(canvas.getByRole("button", { name: "Sign back in" }));
    await expect(args.onSignIn).toHaveBeenCalledOnce();
  },
};
