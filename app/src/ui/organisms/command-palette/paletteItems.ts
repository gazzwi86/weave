import type { GraphNode, KindId, StratumId } from "@/lib/schemas/graph";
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

/**
 * Rules' five tabs and Import's Documents tab each need their own row —
 * unlike every other PAGE_LABELS entry, "Rules" has no single destination of
 * its own, so these carry a `?tab=` query string PAGE_LABELS' generic
 * `id → route` mapping can't express. Mirrors prototype.html's PALETTE_ITEMS
 * (Phase 3a) — Agent permissions deliberately has no row here; it moved to
 * Settings → Models & AI (Phase 2b), so it has no page entry of its own.
 */
const TAB_PAGE_ITEMS: readonly PaletteItem[] = [
  {
    id: "page:/import?tab=docs",
    group: "Pages",
    name: "Import — Documents",
    type: "Constitution",
  },
  {
    id: "page:/rules?tab=statements",
    group: "Pages",
    name: "Rules — Statements",
    type: "Constitution",
  },
  {
    id: "page:/rules?tab=checks",
    group: "Pages",
    name: "Rules — Checks",
    type: "Constitution",
  },
  {
    id: "page:/rules?tab=derivations",
    group: "Pages",
    name: "Rules — Derivations",
    type: "Constitution",
  },
  {
    id: "page:/rules?tab=vocabulary",
    group: "Pages",
    name: "Rules — Vocabulary",
    type: "Constitution",
  },
  {
    id: "page:/rules?tab=questions",
    group: "Pages",
    name: "Rules — Questions",
    type: "Constitution",
  },
];

export const STATIC_PAGE_ITEMS: readonly PaletteItem[] = [
  ...Object.entries(PAGE_LABELS).map(([id, { name, section }]) => ({
    id: `page:${ITEM_ROUTES[id] ?? "/overview"}`,
    group: "Pages",
    name,
    type: section,
  })),
  ...TAB_PAGE_ITEMS,
];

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

/**
 * Entities group — searchOnly, built from the graph's node list. Two rows per
 * entity, one per destination (`entity:` selects it on the Explore canvas,
 * `entity-page:` opens it on the Entities screen) — same convention as
 * `kindPaletteItems` below, so every hit's row name says where Enter goes.
 */
export function entityPaletteItems(
  nodes: readonly GraphNode[],
  kinds: Partial<Readonly<Record<KindId, { label: string; color: string }>>>,
): readonly PaletteItem[] {
  return nodes.flatMap((n) => {
    const kind = kinds[n.kind];
    const type = kind?.label ?? n.kind;
    return [
      {
        id: `entity:${n.id}`,
        group: "Entities",
        name: `${n.name} — in Explore`,
        type,
        dotColor: kind?.color,
        searchOnly: true,
      },
      {
        id: `entity-page:${n.id}`,
        group: "Entities",
        name: `${n.name} — in Entities`,
        type,
        dotColor: kind?.color,
        searchOnly: true,
      },
    ];
  });
}

/**
 * Types group — searchOnly, one pair of rows per kind (`kind:` isolates it on
 * the Explore canvas via `?isolateKind=`, `kind-page:` opens it on the Types
 * screen via `?select=`). Built from the graph's kind map so counts never
 * drift from what Explore/Types themselves show — every kind exists whether
 * or not it currently has entities.
 */
export function kindPaletteItems(
  kinds: Partial<Readonly<Record<KindId, { label: string; color: string }>>>,
): readonly PaletteItem[] {
  return (Object.entries(kinds) as [KindId, { label: string; color: string }][]).flatMap(
    ([id, kind]) => [
      {
        id: `kind:${id}`,
        group: "Types",
        name: `${kind.label} — in Explore`,
        type: "Type",
        dotColor: kind.color,
        searchOnly: true,
      },
      {
        id: `kind-page:${id}`,
        group: "Types",
        name: `${kind.label} — in Types`,
        type: "Type",
        dotColor: kind.color,
        searchOnly: true,
      },
    ],
  );
}

/**
 * Strata group — searchOnly, one row per stratum (`stratum:` isolates it on
 * the Explore canvas via `?stratum=`). No second destination — unlike
 * entities/kinds, a stratum has no dedicated screen of its own yet.
 */
export function stratumPaletteItems(
  strata: Partial<Readonly<Record<StratumId, { label: string }>>>,
): readonly PaletteItem[] {
  return (Object.entries(strata) as [StratumId, { label: string }][]).map(([id, s]) => ({
    id: `stratum:${id}`,
    group: "Strata",
    name: `${s.label} — in Explore`,
    type: "Stratum",
    searchOnly: true,
  }));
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
