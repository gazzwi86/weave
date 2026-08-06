import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import {
  SettingsModelsTemplate,
  type ProviderRow,
  type SettingsModelsTemplateProps,
} from "./SettingsModelsTemplate";

// `AgentPermissionsCard` (embedded below `PricesCard`) fetches its own data via
// react-query, so every render needs a provider — same as `useGates.test.tsx`.
// Its fetches are stubbed to resolve empty, since this suite is about the
// tier-select seed bug, not the agent-permissions matrix.
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    ),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function queryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

/**
 * Regression coverage for the tier-select seed bug: `tiers.*.selected` comes
 * from the DB and can name a model that vanished from `options` (its
 * provider got disconnected). Seeding React state straight from `selected`
 * left the <select> value pointing at a nonexistent <option> — Safari paints
 * the first real option instead, so the placeholder branch never renders and
 * no change event ever fires. State must fall back to "" whenever `selected`
 * isn't in that tier's own `options`.
 */

const PROVIDERS: readonly ProviderRow[] = [
  { name: "Ollama", status: "connected", host: "localhost:11434" },
];

function renderModels(props: Partial<SettingsModelsTemplateProps> = {}) {
  return render(
    <QueryClientProvider client={queryClient()}>
      <ToastProvider>
        <SettingsModelsTemplate
          providers={PROVIDERS}
          tiers={{
            high: { selected: null, options: ["llama3"], hint: "" },
            fast: { selected: null, options: ["llama3"], hint: "" },
          }}
          prices={[]}
          onAddProvider={vi.fn()}
          onTestProvider={vi.fn()}
          onRemoveProvider={vi.fn()}
          onSaveTiers={vi.fn(() => Promise.resolve({ ok: true as const }))}
          onSavePrices={vi.fn(() => Promise.resolve({ ok: true as const }))}
          {...props}
        />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("SettingsModelsTemplate — tier select seed", () => {
  it("seeds the placeholder, not the stale model, when `selected` names a model its provider no longer offers", () => {
    renderModels({
      tiers: {
        high: { selected: "claude-fable-5", options: ["llama3"], hint: "" },
        fast: { selected: null, options: ["llama3"], hint: "" },
      },
    });
    const select = screen.getByLabelText<HTMLSelectElement>("High-reasoning");
    expect(select.value).toBe("");
    expect(
      within(select).getByRole("option", { name: "Connect a provider…" }),
    ).not.toBeNull();
  });

  it("still seeds the real value when `selected` is one of the current options", () => {
    renderModels({
      tiers: {
        high: { selected: "llama3", options: ["llama3"], hint: "" },
        fast: { selected: null, options: ["llama3"], hint: "" },
      },
    });
    expect(screen.getByLabelText<HTMLSelectElement>("High-reasoning").value).toBe(
      "llama3",
    );
  });
});

describe("SettingsModelsTemplate — model floor note", () => {
  it("shows a soft note beside the picker when the selected model is below the floor", () => {
    renderModels({
      tiers: {
        high: {
          selected: "qwen2.5-coder:14b",
          options: ["qwen2.5-coder:14b"],
          belowFloorOptions: ["qwen2.5-coder:14b"],
          hint: "Insight runs, drift checks.",
        },
        fast: { selected: null, options: ["llama3"], hint: "" },
      },
    });
    const select = screen.getByLabelText<HTMLSelectElement>("High-reasoning");
    const describedById = select.getAttribute("aria-describedby");
    expect(describedById).not.toBeNull();
    expect(document.getElementById(describedById ?? "")?.textContent).toContain(
      "below Weave's recommended",
    );
  });

  it("never blocks Save — picking a below-floor model still leaves the Save button enabled once dirty", () => {
    renderModels({
      tiers: {
        high: {
          selected: null,
          options: ["qwen2.5-coder:14b"],
          belowFloorOptions: ["qwen2.5-coder:14b"],
          hint: "",
        },
        fast: { selected: "llama3", options: ["llama3"], hint: "" },
      },
    });
    const select = screen.getByLabelText<HTMLSelectElement>("High-reasoning");
    fireEvent.change(select, { target: { value: "qwen2.5-coder:14b" } });
    expect(
      document.getElementById(select.getAttribute("aria-describedby") ?? "")?.textContent,
    ).toContain("below Weave's recommended");
    const saveButtons = screen.getAllByRole<HTMLButtonElement>("button", {
      name: "Save",
    });
    expect(saveButtons[0].disabled).toBe(false);
  });

  it("shows the ordinary hint, not the floor note, for a model that isn't measured below the floor", () => {
    renderModels({
      tiers: {
        high: {
          selected: "claude-fable-5",
          options: ["claude-fable-5"],
          belowFloorOptions: [],
          hint: "Insight runs, drift checks.",
        },
        fast: { selected: null, options: ["llama3"], hint: "" },
      },
    });
    const select = screen.getByLabelText<HTMLSelectElement>("High-reasoning");
    const describedById = select.getAttribute("aria-describedby");
    expect(document.getElementById(describedById ?? "")?.textContent).toBe(
      "Insight runs, drift checks.",
    );
  });

  it("stays silent (no note) when belowFloorOptions is absent — an unmeasured model is never flagged", () => {
    renderModels({
      tiers: {
        high: {
          selected: "some-custom-model",
          options: ["some-custom-model"],
          hint: "a normal hint",
        },
        fast: { selected: null, options: ["llama3"], hint: "" },
      },
    });
    const select = screen.getByLabelText<HTMLSelectElement>("High-reasoning");
    const describedById = select.getAttribute("aria-describedby");
    expect(document.getElementById(describedById ?? "")?.textContent).toBe(
      "a normal hint",
    );
  });
});

describe("SettingsModelsTemplate — gated price inputs", () => {
  /**
   * The gate rule (PermissionNote.tsx): a control a role cannot use is
   * `aria-disabled` and focusable, never natively `disabled`, or the keyboard
   * loses the reason with it. The price boxes broke that rule while the tiers
   * Save two cards above stated it in a comment. Flip `readOnly` back to
   * `disabled` and this fails.
   */
  it("gates the price boxes with aria-disabled and readOnly, never the native attribute", () => {
    renderModels({
      gates: { models: "An Owner manages provider keys — ask an Owner for the role." },
      prices: [
        {
          provider: "Ollama",
          model: "llama3",
          inputUsdPerMTok: null,
          outputUsdPerMTok: null,
        },
      ],
    });
    const box = screen.getByLabelText<HTMLInputElement>(
      "Input price per million tokens for llama3",
    );
    expect(box.disabled).toBe(false);
    expect(box.readOnly).toBe(true);
    expect(box.getAttribute("aria-disabled")).toBe("true");
    // The reason is reachable, not hover-only.
    expect(box.getAttribute("aria-describedby")).toBe("gate-prices-card");
    // Every gated card on the screen states the same reason, so match the one
    // the price boxes point at rather than the first of many.
    expect(document.getElementById("gate-prices-card")?.textContent).toContain(
      "An Owner manages provider keys",
    );
  });
});
