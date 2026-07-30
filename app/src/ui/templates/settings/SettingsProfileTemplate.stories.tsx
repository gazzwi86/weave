import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import { SettingsProfileTemplate } from "./SettingsProfileTemplate";

const meta = {
  title: "Templates/Settings/SettingsProfileTemplate",
  component: SettingsProfileTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <ToastProvider>
        <div style={{ height: "100dvh" }}>
          <Story />
        </div>
      </ToastProvider>
    ),
  ],
  args: {
    user: {
      name: "Gareth Williams",
      email: "gareth@bellbird.coffee",
      initials: "GW",
      workspaceRole: "Workspace admin",
      rolePreset: "Founder / GM",
    },
    onSignOut: fn(),
    onSave: fn(),
  },
} satisfies Meta<typeof SettingsProfileTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SaveFlow: Story = {
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const save = canvas.getByRole("button", { name: "Save" });
    await expect(save).toBeDisabled();
    await userEvent.selectOptions(
      canvas.getByLabelText("Role / title"),
      "Operations manager",
    );
    await userEvent.click(save);
    await expect(args.onSave).toHaveBeenCalledWith("Operations manager");
    await waitFor(async () => {
      await expect(
        canvas.getByText(/Profile saved — as Operations manager/),
      ).toBeVisible();
    });
    await userEvent.click(canvas.getByRole("button", { name: "Sign out" }));
    await expect(args.onSignOut).toHaveBeenCalled();
  },
};
