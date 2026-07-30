import { DocumentsPanel, type DocumentsPanelProps } from "./DocumentsPanel";
import { RulesPanel, type RulesPanelProps } from "./RulesPanel";
import { StatementsPanel, type StatementsPanelProps } from "./StatementsPanel";
import type { GovTab } from "./GovernanceTemplate";

/**
 * GovernanceTabPanels — picks the active pipeline tab's panel. Extracted from
 * GovernanceTemplate so the three `tab === …` branches live in one small,
 * independently-testable function instead of inflating the template's CC.
 */
export interface GovernanceTabPanelsProps {
  tab: GovTab;
  docs: DocumentsPanelProps;
  statements: StatementsPanelProps;
  rules: RulesPanelProps;
}

export function GovernanceTabPanels({
  tab,
  docs,
  statements,
  rules,
}: Readonly<GovernanceTabPanelsProps>) {
  if (tab === "docs") return <DocumentsPanel {...docs} />;
  if (tab === "statements") return <StatementsPanel {...statements} />;
  return <RulesPanel {...rules} />;
}
