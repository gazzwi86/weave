import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, waitFor, within } from "storybook/test";

import modelsJson from "@seed/data/models.json";
import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import { SettingsModelsTemplate, type ProviderRow } from "./SettingsModelsTemplate";

const PROVIDERS = modelsJson.providers as unknown as readonly ProviderRow[];

const meta = {
  title: "Templates/Settings/SettingsModelsTemplate",
  component: SettingsModelsTemplate,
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
    providers: PROVIDERS,
    tiers: modelsJson.tiers,
    budget: modelsJson.budget,
  },
} satisfies Meta<typeof SettingsModelsTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Configured rows: Anthropic connected + default, OpenAI = standing invalid-key demo. */
export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // "Anthropic"/"OpenAI" also exist as drawer <option>s — assert the rows.
    await expect(canvas.getByText("api.anthropic.com")).toBeVisible();
    await expect(canvas.getByText("default")).toBeVisible();
    await expect(canvas.getByText(/Connected · 128ms/)).toBeVisible();
    await expect(canvas.getByText(/Invalid key ·/)).toBeVisible();
  },
};

/** Tier + budget cards use the save-per-card pattern; cap input validates. */
export const TiersAndBudgetSave: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const saves = canvas.getAllByRole("button", { name: "Save" });
    await expect(saves[0]).toBeDisabled();
    await userEvent.selectOptions(canvas.getByLabelText("High-reasoning"), "gpt-5.2");
    await expect(saves[0]).toBeEnabled();
    await userEvent.click(saves[0]);
    await waitFor(async () => {
      await expect(canvas.getByText(/Model tiers saved/)).toBeVisible();
    });

    const cap = canvas.getByLabelText("Monthly cap (USD)");
    await userEvent.clear(cap);
    await userEvent.type(cap, "not-a-number");
    await userEvent.click(saves[1]);
    await expect(canvas.getByText("Enter the cap as a number of dollars.")).toBeVisible();
    await userEvent.clear(cap);
    await userEvent.type(cap, "800");
    await userEvent.click(saves[1]);
    await waitFor(async () => {
      await expect(canvas.getByText(/Budget saved — \$800\/mo cap/)).toBeVisible();
    });
    // Burn bar re-derives: $400 of $800 = 50%.
    await expect(canvas.getByText(/\(50%\) · resets Aug 1/)).toBeVisible();
  },
};

/** Add-provider drawer: the OpenAI test-connection failure is the standing demo. */
export const AddProviderDrawer: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Add provider" }));
    await waitFor(async () => {
      await expect(canvas.getByLabelText("API key")).toBeVisible();
    });
    await userEvent.selectOptions(canvas.getByLabelText("Provider"), "OpenAI");
    await userEvent.type(canvas.getByLabelText("API key"), "sk-stale");
    await userEvent.click(canvas.getByRole("button", { name: "Test connection" }));
    await waitFor(
      async () => {
        await expect(
          canvas.getByText("OpenAI rejected the key (401) — paste a current one."),
        ).toBeVisible();
      },
      { timeout: 2500 },
    );
    // A healthy provider lands in the configured list.
    await userEvent.selectOptions(canvas.getByLabelText("Provider"), "Google");
    const addButtons = canvas.getAllByRole("button", { name: "Add provider" });
    await userEvent.click(addButtons[addButtons.length - 1]);
    await waitFor(async () => {
      await expect(
        canvas.getByText("Google added — its models now appear in the tier pickers."),
      ).toBeVisible();
    });
    // The new Google row lands with its placeholder host.
    await expect(canvas.getByText("custom endpoint")).toBeVisible();
  },
};

/** Per-provider delete goes through the shared ConfirmModal. */
export const DeleteProvider: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Remove OpenAI" }));
    await waitFor(async () => {
      await expect(canvas.getByText("Remove OpenAI?")).toBeVisible();
    });
    await userEvent.click(canvas.getByRole("button", { name: "Remove" }));
    await waitFor(async () => {
      await expect(
        canvas.getByText("OpenAI removed — its key was discarded."),
      ).toBeVisible();
    });
    expect(canvas.queryByText(/Invalid key ·/)).toBeNull();
  },
};
