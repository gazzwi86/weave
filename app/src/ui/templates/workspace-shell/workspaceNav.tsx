import { Icon } from "@ui/atoms/Icon";
import type { RailSection } from "@ui/organisms/rail/Rail";
import type { SidebarGroup } from "@ui/organisms/sidebar/Sidebar";

/**
 * The mock's chrome structure: rail sections and the per-section sidebar
 * configs (`SIDEBARS` in prototype.html). Structure and icons are app chrome
 * — item ids match the mock's sub-screen ids so notification links
 * (`link.section` / `link.sub`) resolve against them.
 */
export const RAIL_SECTIONS: readonly RailSection[] = [
  { id: "constitution", label: "Constitution", icon: <Icon name="graph" size={19} /> },
  { id: "audit", label: "Activity", icon: <Icon name="scroll" size={19} /> },
  { id: "settings", label: "Settings", icon: <Icon name="gear" size={19} /> },
];

export interface SidebarConfig {
  title: string;
  groups: readonly SidebarGroup[];
}

export const CONSTITUTION_SIDEBAR: SidebarConfig = {
  title: "Constitution",
  groups: [
    {
      label: "Model",
      items: [
        { id: "overview", label: "Overview", icon: <Icon name="home" /> },
        { id: "explore", label: "Explore", icon: <Icon name="graph" /> },
        { id: "types", label: "Types", icon: <Icon name="tag" /> },
        { id: "instances", label: "Entities", icon: <Icon name="table" /> },
        { id: "query", label: "Ask", icon: <Icon name="sparkles" /> },
      ],
    },
    {
      label: "Wiki",
      items: [{ id: "wiki", label: "Wiki", icon: <Icon name="scroll" /> }],
    },
    {
      label: "Changes",
      items: [{ id: "versions", label: "Versions & changes", icon: <Icon name="git" /> }],
    },
    {
      label: "Governance",
      items: [
        { id: "glossary", label: "Glossary", icon: <Icon name="book" /> },
        { id: "governance", label: "Constitution rules", icon: <Icon name="shield" /> },
        { id: "ce-strategy", label: "Goals & drivers", icon: <Icon name="target" /> },
      ],
    },
    {
      label: "Tools",
      items: [
        { id: "ce-ingest", label: "Import", icon: <Icon name="upload" /> },
        { id: "ce-interviews", label: "Interviews", icon: <Icon name="msg" /> },
        { id: "ce-reasoning", label: "Insights", icon: <Icon name="brain" /> },
      ],
    },
  ],
};

export const AUDIT_SIDEBAR: SidebarConfig = {
  title: "Activity",
  groups: [
    {
      label: "Provenance",
      items: [
        { id: "aud-dashboard", label: "Overview", icon: <Icon name="gauge" /> },
        { id: "aud-ledger", label: "History", icon: <Icon name="scroll" /> },
        { id: "aud-runs", label: "Inference runs", icon: <Icon name="brain" /> },
      ],
    },
  ],
};

export const SETTINGS_SIDEBAR: SidebarConfig = {
  title: "Settings",
  groups: [
    {
      label: "Workspace",
      items: [
        { id: "set-general", label: "General", icon: <Icon name="gear" /> },
        { id: "set-members", label: "Members", icon: <Icon name="user" /> },
        { id: "set-notifications", label: "Notifications", icon: <Icon name="bell" /> },
        { id: "set-models", label: "Models & AI", icon: <Icon name="sparkles" /> },
        { id: "set-billing", label: "Billing & budgets", icon: <Icon name="gauge" /> },
        { id: "set-integrations", label: "Integrations", icon: <Icon name="zap" /> },
      ],
    },
    {
      label: "You",
      items: [
        { id: "set-profile", label: "Profile & preferences", icon: <Icon name="user" /> },
      ],
    },
  ],
};

/**
 * Sidebar-item id → route, for every screen that exists. Shared by the chrome
 * container (sidebar navigation + active-item derivation) and the
 * notification link resolvers (`link.sub` values ARE these item ids).
 */
export const ITEM_ROUTES: Readonly<Record<string, string>> = {
  overview: "/overview",
  explore: "/explore",
  types: "/types",
  instances: "/entities",
  query: "/ask",
  wiki: "/wiki",
  versions: "/versions",
  glossary: "/glossary",
  governance: "/governance",
  "ce-strategy": "/drivers",
  "ce-ingest": "/import",
  "ce-interviews": "/interviews",
  "ce-reasoning": "/insights",
  "aud-dashboard": "/activity",
  "aud-ledger": "/activity/history",
  "aud-runs": "/activity/runs",
  "set-general": "/settings",
  "set-members": "/settings/members",
  "set-notifications": "/settings/notifications",
  "set-models": "/settings/models",
  "set-billing": "/settings/billing",
  "set-integrations": "/settings/integrations",
  "set-profile": "/settings/profile",
};

/** Active sidebar item for a pathname — longest matching route wins, so
 *  `/settings/members` resolves to `set-members`, not `set-general`. */
export function itemIdForPath(pathname: string): string | undefined {
  let best: { id: string; len: number } | undefined;
  for (const [id, route] of Object.entries(ITEM_ROUTES)) {
    const match = pathname === route || pathname.startsWith(`${route}/`);
    if (match && (best === undefined || route.length > best.len))
      best = { id, len: route.length };
  }
  return best?.id;
}

/** Label of a sidebar item — for deriving the breadcrumb from the nav config. */
export function sidebarItemLabel(
  config: SidebarConfig,
  itemId: string,
): string | undefined {
  for (const group of config.groups) {
    const item = group.items.find((i) => i.id === itemId);
    if (item) return item.label;
  }
  return undefined;
}
