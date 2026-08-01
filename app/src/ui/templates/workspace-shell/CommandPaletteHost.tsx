"use client";

import {
  CommandPalette,
  type PaletteItem,
} from "@ui/organisms/command-palette/CommandPalette";
import {
  entityPaletteItems,
  kindPaletteItems,
  STATIC_ACTION_ITEMS,
  STATIC_PAGE_ITEMS,
  stratumPaletteItems,
  wikiPaletteItems,
} from "@ui/organisms/command-palette/paletteItems";

import type { GraphNode, KindId, StratumId } from "@/lib/schemas/graph";
import type { WikiPageMeta } from "@/lib/schemas/wiki";

import { newActionReasons, type Gates, type NewActionKey } from "../permissions";

/** `action:<slug>` (paletteItems.ts's `STATIC_ACTION_ITEMS`) → the
 * `NewActionKey` that gates it — same six create actions Topbar's New menu
 * hides on, so the palette's Actions group and the header menu can never
 * disagree about what a role may create. */
const ACTION_ITEM_TO_NEW_ACTION_KEY: Partial<Readonly<Record<string, NewActionKey>>> = {
  "action:new-proposal": "proposal",
  "action:new-entity": "entity",
  "action:new-relationship": "relationship",
  "action:new-type": "type",
  "action:new-rule": "rule",
  "action:new-term": "term",
};

/**
 * CommandPaletteHost — the one place a route container is allowed to reach
 * the palette organism from: app routes may not import \@ui/organisms directly
 * (architecture guardrail, eslint.config no-restricted-imports), so this thin
 * template assembles the palette's item groups from raw data and renders it.
 * The container (WorkspaceLayout) only ever passes plain data + callbacks.
 */
export interface CommandPaletteHostProps {
  open: boolean;
  nodes: readonly GraphNode[];
  kinds: Partial<Readonly<Record<KindId, { label: string; color: string }>>>;
  strata: Partial<Readonly<Record<StratumId, { label: string }>>>;
  wikiPages: readonly WikiPageMeta[];
  onSelect: (id: string) => void;
  onClose: () => void;
  /**
   * Reasons the signed-in role may not act, per `useGates()`. Filters the
   * Actions group the same way Topbar's New menu hides its own entries —
   * ungranted create actions are dropped from the list, not shown disabled.
   */
  gates?: Gates;
}

export function CommandPaletteHost({
  open,
  nodes,
  kinds,
  strata,
  wikiPages,
  onSelect,
  onClose,
  gates = {},
}: Readonly<CommandPaletteHostProps>) {
  const reasons = newActionReasons(gates);
  const actionItems = STATIC_ACTION_ITEMS.filter((item) => {
    const key = ACTION_ITEM_TO_NEW_ACTION_KEY[item.id];
    return key === undefined || reasons[key] === undefined;
  });
  const items: readonly PaletteItem[] = [
    ...STATIC_PAGE_ITEMS,
    ...actionItems,
    ...entityPaletteItems(nodes, kinds),
    ...kindPaletteItems(kinds),
    ...stratumPaletteItems(strata),
    ...wikiPaletteItems(wikiPages),
  ];
  return (
    <CommandPalette open={open} items={items} onSelect={onSelect} onClose={onClose} />
  );
}
