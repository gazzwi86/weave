import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import modelsJson from "@seed/data/models.json";
import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";
import { GATE_REASONS } from "@ui/templates/permissions";

import type { TestKeyResponse } from "@/lib/schemas/ask";
import type { OperationPolicyRow } from "@/lib/schemas/operation-policy";

import { SettingsModelsTemplate, type ProviderRow } from "./SettingsModelsTemplate";

// AgentPermissionsCard (rendered below the prices card) is self-contained: its
// own useQuery/useGates/useCanvasDrafts, real `fetch`. Storybook has no live
// API behind it, so every story now needs a QueryClientProvider (meta-level
// decorator below) plus a default `window.fetch` stub resolving empty for
// `/api/v1/operation-policies` and `/api/v1/members` — the four
// AgentPermissions* stories below override it with real rows via
// `stubAgentPermissionsFetch`.
function defaultFetchStub(): typeof fetch {
  return (input) => {
    let url: string;
    if (typeof input === "string") url = input;
    else if (input instanceof URL) url = input.href;
    else url = input.url;
    if (url.includes("/api/v1/operation-policies"))
      return Promise.resolve(jsonResponse([]));
    if (url.includes("/api/v1/members"))
      return Promise.resolve(jsonResponse([OWNER_MEMBER]));
    if (url.includes("/api/v1/proposals"))
      return Promise.resolve(jsonResponse({ proposals: [] }));
    return Promise.resolve(jsonResponse({}));
  };
}
function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

const OWNER_MEMBER = {
  id: "m-owner",
  name: "Aroha",
  title: "Owner",
  email: "aroha@example.com",
  initials: "A",
  role: "owner",
  type: "person" as const,
  status: "active" as const,
  lastActive: "Just now",
  you: true,
};

const READER_MEMBER = { ...OWNER_MEMBER, role: "reader" };

const POLICY_ROWS: OperationPolicyRow[] = [
  {
    iri: "https://ont.bellbird.coffee/task/make-drink",
    label: "Make drink",
    agentExecutable: true,
    humanOnly: false,
    reason: null,
    escalatesTo: null,
    escalatesToLabel: null,
    escalationWindow: null,
  },
  {
    iri: "https://ont.bellbird.coffee/task/raise-purchase-order",
    label: "Raise purchase order",
    agentExecutable: false,
    humanOnly: true,
    reason: "Commits company money to a supplier",
    escalatesTo: "https://ont.bellbird.coffee/actor/founder-gm",
    escalatesToLabel: "Founder & GM",
    escalationWindow: "PT4H",
  },
];

function stubAgentPermissionsFetch(
  policies: OperationPolicyRow[],
  member = OWNER_MEMBER,
) {
  const real = globalThis.fetch;
  const fake: typeof fetch = (input, init) => {
    let url: string;
    if (typeof input === "string") url = input;
    else if (input instanceof URL) url = input.href;
    else url = input.url;
    if (url.includes("/api/v1/operation-policies")) {
      return Promise.resolve(jsonResponse(policies));
    }
    if (url.includes("/api/v1/members")) {
      return Promise.resolve(jsonResponse([member]));
    }
    if (url.includes("/api/v1/proposals")) {
      return Promise.resolve(jsonResponse({ proposals: [] }));
    }
    return real(input, init);
  };
  globalThis.fetch = fake;
}

const PROVIDERS = modelsJson.providers as unknown as readonly ProviderRow[];
const NO_PROVIDERS = PROVIDERS.filter((p) => p.status === "available");
// Options mirror what the slice serves: the connected provider's catalogue
// (Anthropic is the seeded connected row, its `models` array in models.json).
const OPTIONS = modelsJson.providers[0].models ?? [];
const TIERS = {
  high: { ...modelsJson.tiers.high, options: OPTIONS },
  fast: { ...modelsJson.tiers.fast, options: OPTIONS },
};
// Spend and the reset label are DERIVED server-side (0022) and are not in the
// seed — the story supplies them the way the slice would.
const BUDGET = { ...modelsJson.budget, spendUsd: 400, resetsOn: "Sep 1" };
const PRICES = OPTIONS.map((model) => ({
  provider: "Anthropic",
  model,
  inputUsdPerMTok: null,
  outputUsdPerMTok: null,
}));

const meta = {
  title: "Templates/Settings/SettingsModelsTemplate",
  component: SettingsModelsTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => {
      // Every story renders `AgentPermissionsCard` (embedded in the template),
      // which needs a QueryClientProvider and a `fetch` to hit. Per-story
      // decorators for the four AgentPermissions* stories below override this
      // default stub with real rows via `stubAgentPermissionsFetch`.
      globalThis.fetch = defaultFetchStub();
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      return (
        <QueryClientProvider client={client}>
          <ToastProvider>
            <div style={{ height: "100dvh" }}>
              <Story />
            </div>
          </ToastProvider>
        </QueryClientProvider>
      );
    },
  ],
  args: {
    providers: PROVIDERS,
    tiers: TIERS,
    budget: BUDGET,
    prices: PRICES,
    gates: {},
    onAddProvider: fn(() => Promise.resolve({ ok: true as const, modelCount: 3 })),
    onSaveTiers: fn(() => Promise.resolve({ ok: true as const })),
    onSaveBudget: fn(() => Promise.resolve({ ok: true as const })),
    onSavePrices: fn(() => Promise.resolve({ ok: true as const })),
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

/** Tier and budget saves both go through their real callbacks. */
export const TiersAndBudgetSave: Story = {
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const saves = canvas.getAllByRole("button", { name: "Save" });
    await expect(saves[0]).toBeDisabled();
    await userEvent.selectOptions(
      canvas.getByLabelText("High-reasoning"),
      "claude-opus-4-8",
    );
    await expect(saves[0]).toBeEnabled();
    await userEvent.click(saves[0]);
    await expect(args.onSaveTiers).toHaveBeenCalledWith({
      high: "claude-opus-4-8",
      fast: "claude-haiku-4-5",
    });
    await waitFor(async () => {
      await expect(canvas.getByText(/Model tiers saved/)).toBeVisible();
    });

    const cap = canvas.getByLabelText("Monthly cap (USD)");
    await userEvent.clear(cap);
    await userEvent.type(cap, "not-a-number");
    await userEvent.click(saves[1]);
    await expect(canvas.getByText("Enter the cap as a number of dollars.")).toBeVisible();
    await expect(args.onSaveBudget).not.toHaveBeenCalled();
    await userEvent.clear(cap);
    await userEvent.type(cap, "800");
    await userEvent.click(saves[1]);
    await expect(args.onSaveBudget).toHaveBeenCalledWith({
      enabled: true,
      monthlyCapUsd: 800,
      alertAtPct: 80,
      hardStop: true,
    });
    await waitFor(async () => {
      await expect(canvas.getByText(/Budget saved — \$800\/mo cap/)).toBeVisible();
    });
    // Burn bar re-derives: $400.00 of $800 = 50%.
    await expect(canvas.getByText(/\(50%\) · resets Sep 1/)).toBeVisible();
  },
};

/**
 * Budgeting off: no cap, no alert %, no hard stop — the card stops asking. This
 * is the all-local (Ollama) deployment, where nothing costs anything.
 */
export const BudgetingDisabled: Story = {
  args: { budget: { ...BUDGET, enabled: false, monthlyCapUsd: null } },
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByLabelText("Monthly cap (USD)")).toBeNull();
    await userEvent.click(
      canvas.getByRole("switch", { name: "Track AI spend against a budget" }),
    );
    await expect(canvas.getByLabelText("Monthly cap (USD)")).toBeVisible();
    await userEvent.click(canvas.getAllByRole("button", { name: "Save" })[1]);
    // Enabling with no cap is refused at the form, not by a 500 from Postgres.
    await expect(canvas.getByText("Enter the cap as a number of dollars.")).toBeVisible();
    await expect(args.onSaveBudget).not.toHaveBeenCalled();
  },
};

/** A blank price box is the unpriced (free) state and saves as null. */
export const PriceSave: Story = {
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByLabelText(
      "Input price per million tokens for claude-fable-5",
    );
    await expect(input).toHaveValue("");
    await userEvent.type(input, "3");
    await userEvent.click(canvas.getAllByRole("button", { name: "Save" })[2]);
    await expect(args.onSavePrices).toHaveBeenCalledWith([
      {
        provider: "Anthropic",
        model: "claude-fable-5",
        inputUsdPerMTok: 3,
        outputUsdPerMTok: null,
      },
      ...PRICES.slice(1),
    ]);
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
      undefined,
    );
    await waitFor(async () => {
      await expect(canvas.getByText("Anthropic accepted the key.")).toBeVisible();
    });
    const addButtons = canvas.getAllByRole("button", { name: "Add provider" });
    await userEvent.click(addButtons[addButtons.length - 1]);
    await expect(args.onAddProvider).toHaveBeenCalledWith(
      "Anthropic",
      "sk-ant-freshkey1",
      undefined,
    );
  },
};

/** A base-URL provider (Ollama) connects keyless — the key field is optional
 * and Add passes the endpoint through so the server can list its models. */
export const OllamaKeylessAdd: Story = {
  play: async ({ args, canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Add provider" }));
    await waitFor(async () => {
      await expect(canvas.getByLabelText("Provider")).toBeVisible();
    });
    await userEvent.selectOptions(canvas.getByLabelText("Provider"), "Ollama (local)");
    await waitFor(async () => {
      await expect(canvas.getByLabelText("API key (optional)")).toBeVisible();
    });
    await expect(canvas.getByLabelText("Base URL")).toBeVisible();
    // Testable keyless: the probe hits the endpoint's models list.
    await expect(
      canvas.getByRole("button", { name: "Test connection" }),
    ).not.toHaveAttribute("aria-disabled", "true");
    const addButtons = canvas.getAllByRole("button", { name: "Add provider" });
    await userEvent.click(addButtons[addButtons.length - 1]);
    await expect(args.onAddProvider).toHaveBeenCalledWith(
      "Ollama (local)",
      "",
      "http://host.docker.internal:11434/v1",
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

/** Agent permissions: no tasks — the matrix's own empty state, not a blank card. */
export const AgentPermissionsEmpty: Story = {
  decorators: [
    (Story) => {
      stubAgentPermissionsFetch([]);
      return <Story />;
    },
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(async () => {
      await expect(canvas.getByText("No tasks yet.")).toBeVisible();
    });
  },
};

/** Agent permissions: seeded rows — one agent-executable, one human-only with
 * its reason and escalation target, per the plan's own seed. */
export const AgentPermissionsSeeded: Story = {
  decorators: [
    (Story) => {
      stubAgentPermissionsFetch(POLICY_ROWS);
      return <Story />;
    },
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(async () => {
      await expect(canvas.getByText("Make drink")).toBeVisible();
    });
    await expect(canvas.getByText("Commits company money to a supplier")).toBeVisible();
    await expect(canvas.getByText("Founder & GM")).toBeVisible();
    await expect(canvas.getByText("PT4H")).toBeVisible();
  },
};

/** Selecting rows and bulk-setting a field dirties them and enables Save —
 * the checkbox column + "Set selected" bar is the point, not a per-row form. */
export const AgentPermissionsDirty: Story = {
  decorators: [
    (Story) => {
      stubAgentPermissionsFetch(POLICY_ROWS);
      return <Story />;
    },
  ],
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await waitFor(async () => {
      await expect(canvas.getByText("Make drink")).toBeVisible();
    });
    await userEvent.click(canvas.getByLabelText("Select Make drink"));
    await userEvent.click(canvas.getByRole("button", { name: "Set human only" }));
    const saveButtons = canvas.getAllByRole("button", { name: "Save" });
    await expect(saveButtons[saveButtons.length - 1]).toBeEnabled();
  },
};

/** A non-Owner sees the matrix's Save gated with a reason, same as every other
 * card on this page — the server is the boundary, this is honesty about it. */
export const AgentPermissionsGated: Story = {
  decorators: [
    (Story) => {
      stubAgentPermissionsFetch(POLICY_ROWS, READER_MEMBER);
      return <Story />;
    },
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(async () => {
      await expect(canvas.getByText("Make drink")).toBeVisible();
    });
    const saveButtons = canvas.getAllByRole("button", { name: "Save" });
    await expect(saveButtons[saveButtons.length - 1]).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(
      canvas.getByText(
        "A Contributor stages changes on a proposal — ask an Owner for the role.",
      ),
    ).toBeVisible();
  },
};
