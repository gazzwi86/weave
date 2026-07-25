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
    await userEvent.type(canvas.getByLabelText("Password"), "letmein-please");
    await userEvent.click(canvas.getByRole("button", { name: "Sign in" }));
    // The credential goes to the container verbatim — Better Auth judges it, not us.
    await expect(args.onSignIn).toHaveBeenCalledWith(
      "gareth@bellbird.coffee",
      "letmein-please",
    );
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

/** A rejected credential — the server's own message, shown as-is. */
export const ServerError: Story = {
  args: { error: "Invalid email or password" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(async () => {
      await expect(canvas.getByRole("alert")).toHaveTextContent(
        "Invalid email or password",
      );
    });
  },
};

/** A call in flight: submitting again would issue a second sign-in. */
export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "Signing in…" })).toBeDisabled();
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
