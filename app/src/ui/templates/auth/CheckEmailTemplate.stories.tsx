import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { CheckEmailTemplate } from "./CheckEmailTemplate";

const meta = {
  title: "Templates/Auth/CheckEmailTemplate",
  component: CheckEmailTemplate,
  parameters: { layout: "fullscreen" },
  args: {
    email: "rod@bellbird.coffee",
    onComplete: fn(),
    onWrongAddress: fn(),
  },
} satisfies Meta<typeof CheckEmailTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    // Entrance keyframes start at opacity 0 — visibility waits them out.
    await waitFor(async () => {
      await expect(canvas.getByText("rod@bellbird.coffee")).toBeVisible();
    });
    await userEvent.click(canvas.getByRole("button", { name: "Open the link (demo)" }));
    await expect(args.onComplete).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Wrong address?" }));
    await expect(args.onWrongAddress).toHaveBeenCalled();
  },
};
