import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { SignInTemplate } from "./SignInTemplate";

const meta = {
  title: "Templates/Auth/SignInTemplate",
  component: SignInTemplate,
  parameters: { layout: "fullscreen" },
  args: {
    defaultEmail: "gareth@bellbird.coffee",
    onSignIn: fn(),
    onSSO: fn(),
    onCreateAccount: fn(),
  },
} satisfies Meta<typeof SignInTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await waitFor(async () => {
      await expect(canvas.getByText("Sign in to Weave")).toBeVisible();
    });
    await userEvent.type(canvas.getByLabelText("Password"), "letmein");
    await userEvent.click(canvas.getByRole("button", { name: "Sign in" }));
    await expect(args.onSignIn).toHaveBeenCalledWith("gareth@bellbird.coffee");
  },
};

export const ValidationErrors: Story = {
  args: { defaultEmail: "" },
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Sign in" }));
    // Entrance keyframes start at opacity 0 — visibility waits them out.
    await waitFor(async () => {
      await expect(canvas.getByText("Enter your work email.")).toBeVisible();
      await expect(canvas.getByText("Enter your password.")).toBeVisible();
    });
    await expect(args.onSignIn).not.toHaveBeenCalled();
  },
};

/** The standing bad-password demo — password "wrong" shows the error path. */
export const BadPassword: Story = {
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText("Password"), "wrong");
    await userEvent.click(canvas.getByRole("button", { name: "Sign in" }));
    await waitFor(async () => {
      await expect(
        canvas.getByText("That password doesn’t match this account."),
      ).toBeVisible();
    });
    await waitFor(async () => {
      await expect(canvas.getByText(/Sign-in failed — check your password/)).toBeVisible();
    });
    await expect(args.onSignIn).not.toHaveBeenCalled();
  },
};

export const SsoAndSignUp: Story = {
  args: { signedOutNote: true },
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("status")).toHaveTextContent(/signed out/);
    await userEvent.click(canvas.getByRole("button", { name: /Okta/ }));
    await expect(args.onSSO).toHaveBeenCalledWith("Okta");
    await userEvent.click(canvas.getByRole("button", { name: "Create an account" }));
    await expect(args.onCreateAccount).toHaveBeenCalled();
  },
};
