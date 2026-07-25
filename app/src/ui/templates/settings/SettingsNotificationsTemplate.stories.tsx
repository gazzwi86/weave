import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, waitFor, within } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import { SettingsNotificationsTemplate } from "./SettingsNotificationsTemplate";

const meta = {
  title: "Templates/Settings/SettingsNotificationsTemplate",
  component: SettingsNotificationsTemplate,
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
} satisfies Meta<typeof SettingsNotificationsTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Toggles save on click with a success toast (custom copy where the mock has it). */
export const ToggleSaves: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const budget = canvas.getByRole("switch", { name: "Budget alerts" });
    await expect(budget).toHaveAttribute("aria-checked", "false");
    await userEvent.click(budget);
    await expect(budget).toHaveAttribute("aria-checked", "true");
    await waitFor(async () => {
      await expect(
        canvas.getByText(/Budget alerts on — you’ll hear when spend crosses/),
      ).toBeVisible();
    });
  },
};

/** The standing failure demo: optimistic flip, then revert + error toast. */
export const SaveFailureReverts: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole("switch", { name: "Version published" });
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await waitFor(
      async () => {
        await expect(
          canvas.getByText(/Couldn’t save “Version published notifications”/),
        ).toBeVisible();
        await expect(toggle).toHaveAttribute("aria-checked", "true");
      },
      { timeout: 2000 },
    );
  },
};
