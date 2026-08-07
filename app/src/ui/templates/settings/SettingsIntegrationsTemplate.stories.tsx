import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, waitFor, within } from "storybook/test";

import integrationsJson from "@seed/data/integrations.json";
import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import {
  SettingsIntegrationsTemplate,
  type IntegrationRow,
} from "./SettingsIntegrationsTemplate";

const INTEGRATIONS =
  integrationsJson.integrations as unknown as readonly IntegrationRow[];

const meta = {
  title: "Templates/Settings/SettingsIntegrationsTemplate",
  component: SettingsIntegrationsTemplate,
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
  args: { workspaceName: "Bellbird Coffee", integrations: INTEGRATIONS },
} satisfies Meta<typeof SettingsIntegrationsTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The full Bellbird connector grid: connected, error and available cards. */
export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Square POS")).toBeVisible();
    await expect(canvas.getByText("Auth expired")).toBeVisible();
    await expect(
      canvas.getAllByRole("button", { name: "Connect" }).length,
    ).toBeGreaterThan(0);
  },
};

/** Connect drawer: name is required; connecting flips the card. */
export const ConnectFlow: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getAllByRole("button", { name: "Connect" })[0]);
    await waitFor(async () => {
      await expect(canvas.getByLabelText("Connection name *")).toBeVisible();
    });
    const name = canvas.getByLabelText("Connection name *");
    await userEvent.clear(name);
    // Empty name blocks with an inline error (the drawer's own Connect button).
    const connects = canvas.getAllByRole("button", { name: "Connect" });
    await userEvent.click(connects[connects.length - 1]);
    await expect(canvas.getByText("Give the connection a name.")).toBeVisible();
    await userEvent.type(name, "Bellbird — Snowflake");
    const connects2 = canvas.getAllByRole("button", { name: "Connect" });
    await userEvent.click(connects2[connects2.length - 1]);
    await waitFor(async () => {
      await expect(
        canvas.getByText(/saved on this screen\. No connector runs yet/),
      ).toBeVisible();
    });
  },
};

/** Manage drawer: sync now + disconnect via the shared ConfirmModal. */
export const ManageAndDisconnect: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getAllByRole("button", { name: "Manage" })[0]);
    await waitFor(async () => {
      await expect(canvas.getByText(/read-only metadata/)).toBeVisible();
    });
    await userEvent.click(canvas.getByRole("button", { name: "Sync now" }));
    await waitFor(async () => {
      // Never a result: no connector runs, so there is nothing to report.
      await expect(
        canvas.getByText(/cannot scan .* yet — connector execution is backlog/),
      ).toBeVisible();
    });
    await userEvent.click(canvas.getByRole("button", { name: "Disconnect" }));
    await waitFor(async () => {
      await expect(canvas.getByText(/Disconnect Square POS\?/)).toBeVisible();
    });
    // The ConfirmModal's verb button (the drawer's Disconnect is also present).
    const disconnects = canvas.getAllByRole("button", { name: "Disconnect" });
    await userEvent.click(disconnects[disconnects.length - 1]);
    await waitFor(async () => {
      await expect(
        canvas.getByText("Square POS removed from this screen."),
      ).toBeVisible();
    });
  },
};
