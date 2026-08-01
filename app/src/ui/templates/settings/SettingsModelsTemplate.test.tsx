import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import {
  SettingsModelsTemplate,
  type ProviderRow,
  type SettingsModelsTemplateProps,
} from "./SettingsModelsTemplate";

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
    <ToastProvider>
      <SettingsModelsTemplate
        providers={PROVIDERS}
        tiers={{
          high: { selected: null, options: ["llama3"], hint: "" },
          fast: { selected: null, options: ["llama3"], hint: "" },
        }}
        budget={{
          enabled: true,
          monthlyCapUsd: 100,
          spendUsd: 0,
          alertAtPct: 80,
          hardStop: false,
          resetsOn: "the 1st",
        }}
        prices={[]}
        onAddProvider={vi.fn()}
        onTestProvider={vi.fn()}
        onRemoveProvider={vi.fn()}
        onSaveTiers={vi.fn(() => Promise.resolve({ ok: true as const }))}
        onSaveBudget={vi.fn(() => Promise.resolve({ ok: true as const }))}
        onSavePrices={vi.fn(() => Promise.resolve({ ok: true as const }))}
        {...props}
      />
    </ToastProvider>,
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
