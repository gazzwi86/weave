"use client";

import {
  CommandPalette,
  type PaletteItem,
} from "@ui/organisms/command-palette/CommandPalette";
import {
  entityPaletteItems,
  STATIC_ACTION_ITEMS,
  STATIC_PAGE_ITEMS,
  wikiPaletteItems,
} from "@ui/organisms/command-palette/paletteItems";

import type { GraphNode, KindId } from "@/lib/schemas/graph";
import type { WikiPageMeta } from "@/lib/schemas/wiki";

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
  wikiPages: readonly WikiPageMeta[];
  onSelect: (id: string) => void;
  onClose: () => void;
}

export function CommandPaletteHost({
  open,
  nodes,
  kinds,
  wikiPages,
  onSelect,
  onClose,
}: Readonly<CommandPaletteHostProps>) {
  const items: readonly PaletteItem[] = [
    ...STATIC_PAGE_ITEMS,
    ...STATIC_ACTION_ITEMS,
    ...entityPaletteItems(nodes, kinds),
    ...wikiPaletteItems(wikiPages),
  ];
  return (
    <CommandPalette open={open} items={items} onSelect={onSelect} onClose={onClose} />
  );
}
