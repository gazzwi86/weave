import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import modelsJson from "@seed/data/models.json";
import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";
import { GATE_REASONS } from "@ui/templates/permissions";

import type { TestKeyResponse } from "@/lib/schemas/ask";

import { SettingsModelsTemplate, type ProviderRow } from "./SettingsModelsTemplate";

const PROVIDERS = modelsJson.providers as unknown as readonly ProviderRow[];
const NO_PROVIDERS = PROVIDERS.filter((p) => p.status === "available");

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
    gates: {},
    onAddProvider: fn(() => Promise.resolve({ ok: true as const })),
    onTestProvider: fn((provider: string) =>
      Promise.resolve<TestKeyResponse>({
        provider,
        status: "connected",
        detail: `${provider} accepted the key.`,
      }),
    ),
    onRemoveProvider: fn(() => Promise.resolve({ ok: true as const })),
  },
} satisfies Meta<typeof SettingsModelsTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Configured rows: Anthropic connected + default, OpenAI = standing invalid-key row. */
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

/** No configured providers: the empty state, not a blank card. */
export const NoProviders: Story = {
  args: { providers: NO_PROVIDERS },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText("No providers yet — add one to enable AI features."),
    ).toBeVisible();
  },
};

/** Add-provider drawer opens, tests a key for real (`onTestProvider`) and connects. */
export const AddProviderDrawer: Story = {
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Add provider" }));
    await waitFor(async () => {
      await expect(canvas.getByLabelText("API key")).toBeVisible();
    });
    await userEvent.selectOptions(canvas.getByLabelText("Provider"), "Anthropic");
    await userEvent.type(canvas.getByLabelText("API key"), "sk-ant-freshkey1");
    await userEvent.click(canvas.getByRole("button", { name: "Test connection" }));
    await expect(args.onTestProvider).toHaveBeenCalledWith(
      "Anthropic",
      "sk-ant-freshkey1",
    );
    await waitFor(async () => {
      await expect(canvas.getByText("Anthropic accepted the key.")).toBeVisible();
    });
    const addButtons = canvas.getAllByRole("button", { name: "Add provider" });
    await userEvent.click(addButtons[addButtons.length - 1]);
    await expect(args.onAddProvider).toHaveBeenCalledWith(
      "Anthropic",
      "sk-ant-freshkey1",
    );
  },
};

/** A rejected key renders the true outcome — no fake success. */
export const KeyRejected: Story = {
  args: {
    onTestProvider: fn((provider: string) =>
      Promise.resolve<TestKeyResponse>({
        provider,
        status: "rejected",
        detail: "Anthropic rejected the key (401) — paste a current one.",
      }),
    ),
  },
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Add provider" }));
    await userEvent.type(canvas.getByLabelText("API key"), "sk-ant-stalekey1");
    await userEvent.click(canvas.getByRole("button", { name: "Test connection" }));
    await waitFor(async () => {
      await expect(
        canvas.getByText("Anthropic rejected the key (401) — paste a current one."),
      ).toBeVisible();
    });
    await expect(canvas.queryByText(/accepted the key/)).toBeNull();
  },
};

/** A provider with no wired probe (everything but Anthropic) says so honestly. */
export const NotWiredTest: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Add provider" }));
    await waitFor(async () => {
      await expect(canvas.getByLabelText("API key")).toBeVisible();
    });
    await userEvent.selectOptions(canvas.getByLabelText("Provider"), "Google");
    await expect(
      canvas.getByText(
        "Weave cannot test Google live yet — Add provider still saves the key untested.",
      ),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Test connection" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  },
};

/** Per-provider delete goes through the shared ConfirmModal and the real remove callback. */
export const DeleteProvider: Story = {
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Remove OpenAI" }));
    await waitFor(async () => {
      await expect(canvas.getByText("Remove OpenAI?")).toBeVisible();
    });
    await userEvent.click(canvas.getByRole("button", { name: "Remove" }));
    await expect(args.onRemoveProvider).toHaveBeenCalledWith("OpenAI");
    await waitFor(async () => {
      await expect(
        canvas.getByText("OpenAI removed — its key was discarded."),
      ).toBeVisible();
    });
  },
};

/**
 * A non-Owner sees every provider control disabled with a reason, not hidden —
 * reachable by keyboard and screen reader (`aria-disabled`, never plain
 * `disabled`; see PermissionNote). The server enforces the boundary; this is
 * honesty about it.
 */
export const NotOwnerDisabled: Story = {
  args: { gates: { models: GATE_REASONS.models } },
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const addButton = canvas.getByRole("button", { name: "Add provider" });
    await expect(addButton).toHaveAttribute("aria-disabled", "true");
    await expect(addButton).toBeEnabled(); // in the tab order, not `disabled`
    await expect(canvas.getAllByText(GATE_REASONS.models).at(0)).toBeVisible();

    const fixLink = canvas.getByRole("button", { name: "fix" });
    await expect(fixLink).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(fixLink);
    // Drawer only renders its body while `open` (see Drawer.tsx's guard comment
    // — a closed native <dialog> is `display:none` but stays in the DOM, so an
    // always-rendered gated control inside it would report gated yet be
    // unfocusable; Drawer avoids that by not rendering the body at all while
    // closed). So "never opened" means absent, not merely invisible.
    await expect(canvas.queryByLabelText("API key")).toBeNull();

    const removeButton = canvas.getByRole("button", { name: "Remove OpenAI" });
    await expect(removeButton).toHaveAttribute("aria-disabled", "true");
  },
};
