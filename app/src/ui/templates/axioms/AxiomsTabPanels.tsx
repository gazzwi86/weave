import { EmptyState } from "@ui/molecules/empty-state/EmptyState";

import type { AxTab } from "./axiomsDerive";
import { ChecksPanel, type ChecksPanelProps } from "./ChecksPanel";
import { DerivationsPanel } from "./DerivationsPanel";
import { StatementsPanel, type StatementsPanelProps } from "./StatementsPanel";
import { VocabularyPanel } from "./VocabularyPanel";

/**
 * AxiomsTabPanels — picks the active Rules-pipeline tab's panel. Extracted
 * from AxiomsTemplate so the branches live in one small, independently
 * testable function instead of inflating the template's CC (same split
 * GovernanceTabPanels.tsx used before Governance was deleted).
 *
 * Statements, Checks, Derivations and Vocabulary are real panels. Questions is
 * the last placeholder, and Phase 3b task 4 is building it. Derivations is
 * self-contained rather than props-driven: see DerivationsPanel.tsx's header.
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
  return (
    <EmptyState icon="shield" title="Questions — coming in Phase 4">
      Competency questions the reasoner can answer land here in Phase 4.
    </EmptyState>
  );
}
