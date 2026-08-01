import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import type { NotificationGroup } from "@ui/molecules/topbar-notifications/NotificationFlyout";

import { WorkspaceShell, type TopbarNewActions } from "./WorkspaceShell";
import { CONSTITUTION_SIDEBAR } from "./workspaceNav";

/* Day-bucketed sample matching src/data/notifications.json rows. */
const notifications: readonly NotificationGroup[] = [
  {
    label: "Today",
    items: [
      {
        id: "n-shape-violation",
        icon: "shield",
        tone: "danger",
        title: "DatasetClassificationShape violation",
        body: "the staff dataset is missing a data classification.",
        when: "1h ago",
        read: false,
      },
      {
        id: "n-proposal-review",
        icon: "git",
        tone: "accent",
        title: "Proposal “Menu refresh Q3” awaits your review",
        body: "4 of 12 changes reviewed so far.",
        when: "2h ago",
        read: false,
      },
      {
        id: "n-budget-80",
        icon: "gauge",
        tone: "warn",
        title: "AI budget at 80%",
        body: "$400 of the $500 monthly cap used; hard stop at 100%.",
        when: "3h ago",
        read: false,
      },
    ],
  },
  {
    label: "Yesterday",
    items: [
      {
        id: "n-terms-unconfirmed",
        icon: "book",
        tone: "accent",
        title: "3 glossary terms awaiting confirmation",
        body: "AI-drafted terms need a human OK before they ground answers.",
        when: "yesterday",
        read: true,
      },
    ],
  },
];

const meta = {
  title: "Templates/WorkspaceShell",
  component: WorkspaceShell,
  parameters: { layout: "fullscreen" },
  args: {
    activeSectionId: "constitution",
    activeItemId: "explore",
    sidebar: CONSTITUTION_SIDEBAR,
    breadcrumb: ["Constitution", "Explore"],
    user: { name: "Gareth Williams", email: "gareth@bellbird.coffee" },
    unreadCount: notifications.flatMap((g) => g.items).filter((item) => !item.read)
      .length,
    notifications,
    onNavigateSection: fn(),
    onSelectItem: fn(),
    onPaletteOpen: fn(),
    onViolationsClick: fn(),
    onEntitiesClick: fn(),
    newActions: {
      onNewProposal: fn(),
      onNewEntity: fn(),
      onNewRelationship: fn(),
      onNewType: fn(),
      onNewRule: fn(),
      onNewTerm: fn(),
    } satisfies TopbarNewActions,
    onNotificationNavigate: fn(),
    onViewAllNotifications: fn(),
    onMarkAllRead: fn(),
    onProfile: fn(),
    onSignOut: fn(),
    children: (
      <div className="flex h-full items-center justify-center">
        <div className="glass px-8 py-6 text-md text-text-muted">
          Body area — screens/canvases render here.
        </div>
      </div>
    ),
  },
} satisfies Meta<typeof WorkspaceShell>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The whole signed-in chrome composed from the real organisms with the
 * constitution nav config — the visual smoke test for rail + sidebar +
 * topbar + toasts working together.
 */
export const WorkspaceChrome: Story = {};

/** Chrome wiring: rail + sidebar navigation callbacks and the bell flyout. */
export const ChromeInteraction: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Activity" }));
    await expect(args.onNavigateSection).toHaveBeenCalledWith("audit");

    await userEvent.click(canvas.getByRole("button", { name: "Glossary" }));
    await expect(args.onSelectItem).toHaveBeenCalledWith("glossary");

    await userEvent.click(canvas.getByRole("button", { name: /Notifications/ }));
    await expect(canvas.getByRole("dialog", { name: "Notifications" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: /AI budget at 80%/ }));
    await expect(args.onNotificationNavigate).toHaveBeenCalledWith("n-budget-80");
  },
};
