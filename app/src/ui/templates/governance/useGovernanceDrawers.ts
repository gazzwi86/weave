import { useState } from "react";

import type { Rule } from "@/lib/schemas/governance";

import type { RuleDrawerSeed } from "./RuleDrawer";

/**
 * useGovernanceDrawers — the four drawer/modal states (doc viewer, add-doc,
 * rule drawer, retire-confirm) grouped into one hook so GovernanceTemplate
 * declares fewer top-level useState calls.
 */
export function useGovernanceDrawers() {
  const [viewingDoc, setViewingDoc] = useState<string | null>(null);
  const [addDocOpen, setAddDocOpen] = useState(false);
  const [ruleDrawer, setRuleDrawer] = useState<{
    open: boolean;
    seed: RuleDrawerSeed | null;
  }>({ open: false, seed: null });
  const [retiring, setRetiring] = useState<Rule | null>(null);

  return {
    viewingDoc,
    setViewingDoc,
    addDocOpen,
    setAddDocOpen,
    ruleDrawer,
    openRuleDrawer: (seed: RuleDrawerSeed | null) => {
      setRuleDrawer({ open: true, seed });
    },
    closeRuleDrawer: () => {
      setRuleDrawer({ open: false, seed: null });
    },
    retiring,
    setRetiring,
  };
}
