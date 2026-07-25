import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, within } from "storybook/test";

import { SignUpTemplate } from "./SignUpTemplate";

const meta = {
  title: "Templates/Auth/SignUpTemplate",
  component: SignUpTemplate,
  parameters: { layout: "fullscreen" },
  args: { onSubmit: fn(), onSignIn: fn() },
} satisfies Meta<typeof SignUpTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Typed into the form and asserted back out — a fixture, not a credential. */
const TYPED_SECRET = "flat-white-42";

export const Default: Story = {
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText("Full name"), "Rod Sampera");
    await userEvent.type(canvas.getByLabelText("Work email"), "rod@bellbird.coffee");
    await userEvent.type(canvas.getByLabelText("Password"), TYPED_SECRET);
    await userEvent.type(canvas.getByLabelText("Company"), "Bellbird Coffee");
    await userEvent.click(canvas.getByRole("button", { name: "Create account" }));
    await expect(args.onSubmit).toHaveBeenCalledWith({
      name: "Rod Sampera",
      email: "rod@bellbird.coffee",
      password: TYPED_SECRET,
    });
  },
};

export const ValidationErrors: Story = {
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText("Work email"), "rod.sampera@bellbird");
    await userEvent.type(canvas.getByLabelText("Password"), "short");
    await userEvent.click(canvas.getByRole("button", { name: "Create account" }));
    await expect(canvas.getByText("Tell us your name.")).toBeVisible();
    await expect(
      canvas.getByText("That doesn’t look like an email address."),
    ).toBeVisible();
    await expect(canvas.getByText("Use at least 8 characters.")).toBeVisible();
    await expect(canvas.getByText("What’s the company called?")).toBeVisible();
    await expect(args.onSubmit).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Sign in" }));
    await expect(args.onSignIn).toHaveBeenCalled();
  },
};

/** The address is already registered — Better Auth's message, verbatim. */
export const ServerError: Story = {
  args: { error: "User already exists" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent("User already exists");
  },
};
