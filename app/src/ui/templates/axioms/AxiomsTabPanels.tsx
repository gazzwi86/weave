import { EmptyState } from "@ui/molecules/empty-state/EmptyState";

import type { AxTab } from "./axiomsDerive";
import { ChecksPanel, type ChecksPanelProps } from "./ChecksPanel";
import { DerivationsPanel } from "./DerivationsPanel";
import { StatementsPanel, type StatementsPanelProps } from "./StatementsPanel";

/**
 * AxiomsTabPanels — picks the active Rules-pipeline tab's panel. Extracted
 * from AxiomsTemplate so the branches live in one small, independently
 * testable function instead of inflating the template's CC (same split
 * GovernanceTabPanels.tsx used before Governance was deleted).
 *
 * Checks/Statements/Derivations are real panels. Vocabulary and Questions
 * are placeholders naming the phase that builds them — Phase 4. Derivations
 * (Phase 3b task 2) is self-contained rather than props-driven: see
 * DerivationsPanel.tsx's header for why. No tab content beyond the moved
 * panels is a stated non-goal of Phase 3a.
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
