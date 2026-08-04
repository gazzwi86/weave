import { useState } from "react";

import type { Rule, Statement } from "@/lib/schemas/governance";

import type { RuleDrawerSeed } from "./RuleDrawer";
import type { StatementDrawerSeed } from "./StatementDrawer";

/**
 * useAxiomsDrawers — the drawer/modal states (rule drawer, statement drawer,
 * retire-confirm, delete-statement-confirm) grouped into one hook so
 * AxiomsTemplate declares fewer top-level useState calls. Split off
 * useGovernanceDrawers.ts's `viewingDoc`/`addDocOpen` state, which moved to
 * Import's Documents tab with the panel they belong to.
 */
export function useAxiomsDrawers() {
  const [ruleDrawer, setRuleDrawer] = useState<{
    open: boolean;
    seed: RuleDrawerSeed | null;
  }>({ open: false, seed: null });
  const [retiring, setRetiring] = useState<Rule | null>(null);
  const [statementDrawer, setStatementDrawer] = useState<{
    open: boolean;
    seed: StatementDrawerSeed | null;
  }>({ open: false, seed: null });
  const [deletingStatement, setDeletingStatement] = useState<Statement | null>(null);

  return {
    ruleDrawer,
    openRuleDrawer: (seed: RuleDrawerSeed | null) => {
      setRuleDrawer({ open: true, seed });
    },
    closeRuleDrawer: () => {
      setRuleDrawer({ open: false, seed: null });
    },
    retiring,
    setRetiring,
    statementDrawer,
    openStatementDrawer: (seed: StatementDrawerSeed | null) => {
      setStatementDrawer({ open: true, seed });
    },
    closeStatementDrawer: () => {
      setStatementDrawer({ open: false, seed: null });
    },
    deletingStatement,
    setDeletingStatement,
  };
}
