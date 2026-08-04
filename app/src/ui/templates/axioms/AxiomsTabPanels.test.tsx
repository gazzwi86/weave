/**
 * The tab switch, on its own.
 *
 * Five one-line branches nothing covered: the panels each fetch their own slice,
 * so every test that reached this file went through a template and a query
 * client and stopped at the first two tabs. Mocking the panels leaves exactly
 * the decision this function makes, which is which panel a tab id names.
 *
 * Worth its own file because a wrong branch here is invisible in review and
 * obvious to a user: you click Vocabulary and get Questions.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { AxTab } from "./axiomsDerive";

vi.mock("./StatementsPanel", () => ({
  StatementsPanel: () => <div>statements-panel</div>,
}));
vi.mock("./ChecksPanel", () => ({ ChecksPanel: () => <div>checks-panel</div> }));
vi.mock("./DerivationsPanel", () => ({
  DerivationsPanel: () => <div>derivations-panel</div>,
}));
vi.mock("./VocabularyPanel", () => ({
  VocabularyPanel: () => <div>vocabulary-panel</div>,
}));
vi.mock("./QuestionsPanel", () => ({
  QuestionsPanel: () => <div>questions-panel</div>,
}));

const { AxiomsTabPanels } = await import("./AxiomsTabPanels");

const props = {
  statements: {} as never,
  checks: {} as never,
};

describe("AxiomsTabPanels", () => {
  it.each([
    ["statements", "statements-panel"],
    ["checks", "checks-panel"],
    ["derivations", "derivations-panel"],
    ["vocabulary", "vocabulary-panel"],
    ["questions", "questions-panel"],
  ])("renders the %s tab's own panel", (tab, expected) => {
    render(<AxiomsTabPanels tab={tab as AxTab} {...props} />);
    expect(screen.queryByText(expected)).not.toBeNull();
  });
});
