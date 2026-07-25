import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ReactNode } from "react";
import { expect, fn } from "storybook/test";

import { Icon } from "@ui/atoms/Icon";
import { NavTree } from "@ui/molecules/nav-tree/NavTree";
import { Sidebar } from "./Sidebar";
import type { SidebarGroup } from "./Sidebar";

const names = [
  "home",
  "graph",
  "tag",
  "table",
  "sparkles",
  "scroll",
  "git",
  "book",
  "shield",
  "target",
  "upload",
  "brain",
  "gear",
  "user",
  "bell",
  "gauge",
  "zap",
] as const;
const icons = Object.fromEntries(
  names.map((n) => [n, <Icon key={n} name={n} />]),
) as Record<(typeof names)[number], ReactNode>;

/* The mock's current Constitution sidebar (SIDEBARS.constitution), incl. the
   renamed labels: Entities, Ask, Versions & changes, Goals & drivers,
   Import, Insights. */
const constitutionGroups: SidebarGroup[] = [
  {
    label: "Model",
    items: [
      { id: "overview", label: "Overview", icon: icons.home },
      { id: "explore", label: "Explore", icon: icons.graph },
      { id: "types", label: "Types", icon: icons.tag },
      { id: "instances", label: "Entities", icon: icons.table },
      { id: "query", label: "Ask", icon: icons.sparkles },
    ],
  },
  {
    label: "Wiki",
    items: [{ id: "wiki", label: "Wiki", icon: icons.scroll }],
  },
  {
    label: "Changes",
    items: [{ id: "versions", label: "Versions & changes", icon: icons.git }],
  },
  {
    label: "Governance",
    items: [
      { id: "glossary", label: "Glossary", icon: icons.book },
      { id: "governance", label: "Governance", icon: icons.shield },
      { id: "ce-strategy", label: "Goals & drivers", icon: icons.target },
    ],
  },
  {
    label: "Tools",
    items: [
      { id: "ce-ingest", label: "Import", icon: icons.upload },
      { id: "ce-reasoning", label: "Insights", icon: icons.brain },
    ],
  },
];

/* The mock's Settings sidebar (SIDEBARS.settings). */
const settingsGroups: SidebarGroup[] = [
  {
    label: "Workspace",
    items: [
      { id: "set-general", label: "General", icon: icons.gear },
      { id: "set-members", label: "Members", icon: icons.user },
      { id: "set-notifications", label: "Notifications", icon: icons.bell },
      { id: "set-models", label: "Models & AI", icon: icons.sparkles },
      { id: "set-billing", label: "Billing & budgets", icon: icons.gauge },
      { id: "set-integrations", label: "Integrations", icon: icons.zap },
    ],
  },
  {
    label: "You",
    items: [{ id: "set-profile", label: "Profile & preferences", icon: icons.user }],
  },
];

const meta = {
  title: "Organisms/Sidebar",
  component: Sidebar,
  args: {
    title: "Constitution",
    groups: constitutionGroups,
    activeId: "overview",
    onSelect: fn(),
    onToggleCollapse: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ height: 560 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Sidebar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Constitution section — the mock's default sidebar. */
export const Constitution: Story = {};

/** The Settings section config. */
export const Settings: Story = {
  args: { title: "Settings", groups: settingsGroups, activeId: "set-general" },
};

/** Badge pills (`.pill`) and a disabled item. */
export const WithBadgesAndDisabled: Story = {
  args: {
    groups: [
      {
        label: "Changes",
        items: [
          { id: "versions", label: "Versions & changes", icon: icons.git, badge: "3" },
          { id: "archive", label: "Archive", icon: icons.book, disabled: true },
        ],
      },
    ],
    activeId: "versions",
  },
};

/** The Wiki group hosting a nested document tree via the group `slot`. */
export const WithWikiTree: Story = {
  args: {
    activeId: "wiki",
    groups: [
      constitutionGroups[0],
      {
        label: "Wiki",
        items: [{ id: "wiki", label: "Wiki", icon: icons.scroll }],
        slot: (
          <NavTree
            label="Wiki documents"
            activeId="company/culture"
            onSelect={fn()}
            nodes={[
              {
                id: "company",
                label: "Company",
                children: [
                  { id: "company/culture", label: "The Bellbird way" },
                  { id: "company/goals", label: "What we’re aiming at" },
                ],
              },
              {
                id: "governance",
                label: "Governance documents",
                children: [
                  { id: "governance/brand-guidelines-v3", label: "Brand Guidelines v3" },
                ],
              },
            ]}
          />
        ),
      },
    ],
  },
};

/** Collapsed — width animates to zero, content inert. */
export const Collapsed: Story = {
  args: { collapsed: true },
  play: async ({ canvas }) => {
    const nav = canvas.getByRole("navigation", { hidden: true });
    await expect(getComputedStyle(nav).width).toBe("0px");
  },
};

/** Interaction: selecting an item reports its id — no internal routing. */
export const NavigateInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Explore" }));
    await expect(args.onSelect).toHaveBeenCalledOnce();
    await expect(args.onSelect).toHaveBeenCalledWith("explore");
  },
};

/** Interaction: the head's panel toggle requests a collapse. */
export const CollapseInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Hide sidebar" }));
    await expect(args.onToggleCollapse).toHaveBeenCalledOnce();
  },
};
