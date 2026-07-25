import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import { SettingsGeneralTemplate } from "./SettingsGeneralTemplate";

const meta = {
  title: "Templates/Settings/SettingsGeneralTemplate",
  component: SettingsGeneralTemplate,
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
    workspace: {
      name: "Bellbird Coffee",
      description: "Specialty coffee & kitchen — three sites across Melbourne, AU.",
      region: "Australia (ap-southeast-2)",
    },
    onSave: fn(),
  },
} satisfies Meta<typeof SettingsGeneralTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Save is disabled until dirty; validation blocks; success toasts. */
export const SaveFlow: Story = {
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const save = canvas.getByRole("button", { name: "Save" });
    await expect(save).toBeDisabled();

    const name = canvas.getByLabelText("Name");
    await userEvent.clear(name);
    await expect(save).toBeEnabled();
    await userEvent.click(save);
    await expect(canvas.getByText("The workspace needs a name.")).toBeVisible();
    await expect(args.onSave).not.toHaveBeenCalled();

    await userEvent.type(name, "Bellbird Coffee Co");
    await userEvent.click(save);
    await expect(args.onSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Bellbird Coffee Co" }),
    );
    await waitFor(async () => {
      await expect(
        canvas.getByText(/Workspace settings saved — this workspace is/),
      ).toBeVisible();
    });
    await expect(save).toBeDisabled();
  },
};
