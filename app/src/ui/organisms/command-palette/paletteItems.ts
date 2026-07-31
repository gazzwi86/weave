import type { GraphNode, KindId } from "@/lib/schemas/graph";
import type { WikiPageMeta } from "@/lib/schemas/wiki";

import type { PaletteItem } from "./CommandPalette";
import { ITEM_ROUTES } from "@ui/templates/workspace-shell/workspaceNav";

/**
 * Static "Pages" + "Actions" groups — the palette's non-fetched rows, mirroring
 * the mock's `PALETTE_ITEMS` (prototype.html:5078-5114). The Ask row isn't in
 * here — it's synthesized live from whatever the user is typing (see
 * CommandPalette.tsx), not a static item.
 *
 * id format: `page:<route>` / `action:<name>`, read by WorkspaceChrome's
 * onSelect to decide navigation vs. a signal.
 */
const PAGE_LABELS: Readonly<Record<string, { name: string; section: string }>> = {
  overview: { name: "Overview", section: "Constitution" },
  explore: { name: "Explore canvas", section: "Constitution" },
  types: { name: "Types", section: "Constitution" },
  instances: { name: "Entities", section: "Constitution" },
  query: { name: "Ask", section: "Constitution" },
  wiki: { name: "Wiki", section: "Constitution" },
  versions: { name: "Versions & changes", section: "Constitution" },
  glossary: { name: "Glossary", section: "Constitution" },
  governance: { name: "Governance", section: "Constitution" },
  "ce-strategy": { name: "Goals & drivers", section: "Constitution" },
  "ce-ingest": { name: "Import", section: "Constitution" },
  "ce-interviews": { name: "Interviews", section: "Constitution" },
  "ce-reasoning": { name: "Insights", section: "Constitution" },
  "aud-dashboard": { name: "Activity — Overview", section: "Activity" },
  "aud-ledger": { name: "Activity — History", section: "Activity" },
  "aud-runs": { name: "Activity — Inference runs", section: "Activity" },
  "set-general": { name: "Settings — General", section: "Settings" },
  "set-members": { name: "Settings — Members", section: "Settings" },
  "set-notifications": { name: "Settings — Notifications", section: "Settings" },
  "set-models": { name: "Settings — Models & AI", section: "Settings" },
  "set-billing": { name: "Settings — Billing & budgets", section: "Settings" },
  "set-integrations": { name: "Settings — Integrations", section: "Settings" },
  "set-profile": { name: "Settings — Profile & preferences", section: "Settings" },
};

export const STATIC_PAGE_ITEMS: readonly PaletteItem[] = Object.entries(PAGE_LABELS).map(
  ([id, { name, section }]) => ({
    id: `page:${ITEM_ROUTES[id] ?? "/overview"}`,
    group: "Pages",
    name,
    type: section,
  }),
);

/** The global "New" menu's six create actions — same six as Topbar's New menu
 *  (Topbar.tsx's `NEW_MENU_ITEMS`), reachable from the palette too. */
export const STATIC_ACTION_ITEMS: readonly PaletteItem[] = [
  { id: "action:new-proposal", group: "Actions", name: "New proposal", type: "Create" },
  { id: "action:new-entity", group: "Actions", name: "New entity", type: "Create" },
  {
    id: "action:new-relationship",
    group: "Actions",
    name: "New relationship",
    type: "Create",
  },
  { id: "action:new-type", group: "Actions", name: "New type", type: "Create" },
  { id: "action:new-rule", group: "Actions", name: "New rule", type: "Create" },
  { id: "action:new-term", group: "Actions", name: "New term", type: "Create" },
];

/** Entities group — searchOnly, built from the graph's node list. */
export function entityPaletteItems(
  nodes: readonly GraphNode[],
  kinds: Partial<Readonly<Record<KindId, { label: string; color: string }>>>,
): readonly PaletteItem[] {
  return nodes.map((n) => {
    const kind = kinds[n.kind];
    return {
      id: `entity:${n.id}`,
      group: "Entities",
      name: n.name,
      type: kind?.label ?? n.kind,
      dotColor: kind?.color,
      searchOnly: true,
    };
  });
}

/** Wiki group — searchOnly, built from the wiki page list. */
export function wikiPaletteItems(pages: readonly WikiPageMeta[]): readonly PaletteItem[] {
  return pages.map((p) => ({
    id: `wiki:${p.id}`,
    group: "Wiki",
    name: p.title,
    type: "Wiki",
    icon: "scroll",
    searchOnly: true,
  }));
}
