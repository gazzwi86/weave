import type { AxTab } from "./axiomsDerive";
import { ChecksPanel, type ChecksPanelProps } from "./ChecksPanel";
import { DerivationsPanel } from "./DerivationsPanel";
import { QuestionsPanel } from "./QuestionsPanel";
import { StatementsPanel, type StatementsPanelProps } from "./StatementsPanel";
import { VocabularyPanel } from "./VocabularyPanel";

/**
 * AxiomsTabPanels — picks the active Rules-pipeline tab's panel. Extracted
 * from AxiomsTemplate so the branches live in one small, independently
 * testable function instead of inflating the template's CC (same split
 * GovernanceTabPanels.tsx used before Governance was deleted).
 *
 * Every tab is a real panel now: Phase 3b filled the last three. Derivations,
 * Vocabulary and Questions are self-contained rather than props-driven, because
 * each fetches its own slice; see DerivationsPanel.tsx's header for the reasoning.
 */
export interface AxiomsTabPanelsProps {
  tab: AxTab;
  statements: StatementsPanelProps;
  checks: ChecksPanelProps;
}

export function AxiomsTabPanels({
  tab,
  statements,
  checks,
}: Readonly<AxiomsTabPanelsProps>) {
  if (tab === "statements") return <StatementsPanel {...statements} />;
  if (tab === "checks") return <ChecksPanel {...checks} />;
  if (tab === "derivations") return <DerivationsPanel />;
  if (tab === "vocabulary") return <VocabularyPanel />;
  return <QuestionsPanel />;
}
