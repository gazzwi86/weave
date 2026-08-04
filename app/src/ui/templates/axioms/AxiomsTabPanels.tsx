import { EmptyState } from "@ui/molecules/empty-state/EmptyState";

import type { AxTab } from "./axiomsDerive";
import { RulesPanel, type RulesPanelProps } from "./RulesPanel";
import { StatementsPanel, type StatementsPanelProps } from "./StatementsPanel";
import { VocabularyPanel } from "./VocabularyPanel";

/**
 * AxiomsTabPanels — picks the active Rules-pipeline tab's panel. Extracted
 * from AxiomsTemplate so the branches live in one small, independently
 * testable function instead of inflating the template's CC (same split
 * GovernanceTabPanels.tsx used before Governance was deleted).
 *
 * Checks/Statements/Vocabulary are real panels. Derivations and Questions
 * are placeholders naming the phase that builds them — Phase 3b (§19.6,
 * task 3) ships Vocabulary; Phase 4 ships Derivations and Questions.
 */
export interface AxiomsTabPanelsProps {
  tab: AxTab;
  statements: StatementsPanelProps;
  checks: RulesPanelProps;
}

export function AxiomsTabPanels({
  tab,
  statements,
  checks,
}: Readonly<AxiomsTabPanelsProps>) {
  if (tab === "statements") return <StatementsPanel {...statements} />;
  if (tab === "checks") return <RulesPanel {...checks} />;
  if (tab === "derivations")
    return (
      <EmptyState icon="zap" title="Derivations — coming in Phase 4">
        The reasoner&rsquo;s derived facts land here once Phase 4 ships the Why panel and
        derived-fact rendering.
      </EmptyState>
    );
  if (tab === "vocabulary") return <VocabularyPanel />;
  return (
    <EmptyState icon="shield" title="Questions — coming in Phase 4">
      Competency questions the reasoner can answer land here in Phase 4.
    </EmptyState>
  );
}
