import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { UserMenu } from "./UserMenu";

const meta = {
  title: "Molecules/UserMenu",
  component: UserMenu,
  args: {
    user: {
      name: "Gareth Williams",
      email: "gareth@bellbird.coffee",
    },
    onProfile: fn(),
    onSignOut: fn(),
    onClose: fn(),
  },
} satisfies Meta<typeof UserMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Profile item fires its callback. */
export const ProfileAction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole("menuitem", { name: "Profile & preferences" }),
    );
    await expect(args.onProfile).toHaveBeenCalledOnce();
  },
};
