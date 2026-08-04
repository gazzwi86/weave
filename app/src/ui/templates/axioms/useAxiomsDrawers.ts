import { useState } from "react";

import type { Rule, Statement } from "@/lib/schemas/governance";

import type { CheckDrawerSeed } from "./CheckDrawer";
import type { StatementDrawerSeed } from "./StatementDrawer";

/** Identifies one derived fact for the Why? drawer — a run/seq pair is the
 *  proof route's own address (`GET .../runs/{id}/facts/{seq}/proof`), plus
 *  the fact's rendered sentence so the drawer has a headline before its
 *  fetch resolves. */
export interface WhyDrawerSeed {
  runId: string;
  seq: number;
  sentence: string;
  /** The rule that produced this fact — feeds "View rule"'s deep link. */
  axiomIri: string;
}

/**
 * useAxiomsDrawers — the drawer/modal states (rule drawer, statement drawer,
 * retire-confirm, delete-statement-confirm, why drawer) grouped into one
 * hook so AxiomsTemplate declares fewer top-level useState calls. Split off
 * useGovernanceDrawers.ts's `viewingDoc`/`addDocOpen` state, which moved to
 * Import's Documents tab with the panel they belong to.
 *
 * `why` is Phase 4 (§19.7 task 6): DerivationsPanel is self-contained (see
 * its own header comment) rather than props-driven, so it calls this hook
 * itself for just the `why` slice — a second, independent instance from
 * AxiomsTemplate's, harmless because the two never share a drawer.
 */
export function useAxiomsDrawers() {
  const [check, setCheck] = useState<{
    open: boolean;
    seed: CheckDrawerSeed | null;
  }>({ open: false, seed: null });
  const [retiring, setRetiring] = useState<Rule | null>(null);
  const [statementDrawer, setStatementDrawer] = useState<{
    open: boolean;
    seed: StatementDrawerSeed | null;
  }>({ open: false, seed: null });
  const [deletingStatement, setDeletingStatement] = useState<Statement | null>(null);
  const [why, setWhy] = useState<{ open: boolean; seed: WhyDrawerSeed | null }>({
    open: false,
    seed: null,
  });

  return {
    check,
    openCheck: (seed: CheckDrawerSeed | null) => {
      setCheck({ open: true, seed });
    },
    closeCheck: () => {
      setCheck({ open: false, seed: null });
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
    why,
    openWhy: (seed: WhyDrawerSeed) => {
      setWhy({ open: true, seed });
    },
    closeWhy: () => {
      setWhy({ open: false, seed: null });
    },
  };
}
