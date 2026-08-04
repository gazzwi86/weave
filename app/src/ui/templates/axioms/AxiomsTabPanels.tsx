import { EmptyState } from "@ui/molecules/empty-state/EmptyState";

import type { AxTab } from "./axiomsDerive";
import { ChecksPanel, type ChecksPanelProps } from "./ChecksPanel";
import { StatementsPanel, type StatementsPanelProps } from "./StatementsPanel";

/**
 * AxiomsTabPanels — picks the active Rules-pipeline tab's panel. Extracted
 * from AxiomsTemplate so the branches live in one small, independently
 * testable function instead of inflating the template's CC (same split
 * GovernanceTabPanels.tsx used before Governance was deleted).
 *
 * Checks/Statements are real, moved panels. Derivations, Vocabulary and
 * Questions are placeholders naming the phase that builds them — Phase 3b
 * (Checks→shape UI rename, Derivations skeleton) and Phase 4 (Vocabulary,
 * Questions, the Why panel). No tab content beyond the two moved panels is a
 * stated non-goal of Phase 3a.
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
  if (tab === "derivations")
    return (
      <EmptyState icon="zap" title="Derivations — coming in Phase 4">
        The reasoner&rsquo;s derived facts land here once Phase 4 ships the Why panel and
        derived-fact rendering.
      </EmptyState>
    );
  if (tab === "vocabulary")
    return (
      <EmptyState icon="shield" title="Vocabulary — coming in Phase 4">
        The compiled term/relation vocabulary the reasoner checks against lands here in
        Phase 4.
      </EmptyState>
    );
  return (
    <EmptyState icon="shield" title="Questions — coming in Phase 4">
      Competency questions the reasoner can answer land here in Phase 4.
    </EmptyState>
  );
}
