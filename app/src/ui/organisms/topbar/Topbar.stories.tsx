import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, waitFor } from "storybook/test";

import type { NotificationGroup } from "@ui/molecules/topbar-notifications/NotificationFlyout";

import { Topbar, type TopbarCounts, type TopbarNewActions } from "./Topbar";

const notifications: readonly NotificationGroup[] = [
  {
    label: "Today",
    items: [
      {
        id: "shape-violation",
        icon: "shield",
        tone: "danger",
        title: "DatasetClassificationShape violation",
        body: "staff dataset has no data classification.",
        when: "1 h ago",
        read: false,
      },
      {
        id: "proposal-review",
        icon: "git",
        tone: "build",
        title: "Proposal “Menu refresh Q3” awaits your review",
        body: "4 of 12 reviewed.",
        when: "2 h ago",
        read: false,
      },
      {
        id: "budget-80",
        icon: "gauge",
        tone: "warn",
        title: "AI budget at 80%",
        body: "$400 of $500 used this month.",
        when: "3 h ago",
        read: false,
      },
    ],
  },
  {
    label: "Yesterday",
    items: [
      {
        id: "glossary-terms",
        icon: "book",
        tone: "accent",
        title: "3 glossary terms awaiting confirmation",
        body: "drafted from the graph by the Weave agent.",
        when: "Yesterday, 16:40",
        read: true,
      },
    ],
  },
];

const meta = {
  title: "Organisms/Topbar",
  component: Topbar,
  parameters: { layout: "fullscreen" },
  args: {
    breadcrumb: ["Constitution", "Overview"],
    unreadCount: 0,
    user: {
      name: "Gareth Williams",
      email: "gareth@bellbird.coffee",
    },
    notifications,
    onPaletteOpen: fn(),
    onNotificationOpen: fn(),
    onNotificationNavigate: fn(),
    onViewAllNotifications: fn(),
    onMarkAllRead: fn(),
    onProfile: fn(),
    onSignOut: fn(),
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
  },
} satisfies Meta<typeof Topbar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** All read — no unread dot on the bell. */
export const Default: Story = {};

/** Unread notifications — the bell carries the pulsing dot. */
export const Unread: Story = {
  args: { unreadCount: 3 },
  play: async ({ args, canvas }) => {
    await expect(
      canvas.getByRole("button", {
        name: `Notifications (${String(args.unreadCount)} unread)`,
      }),
    ).toBeVisible();
  },
};

const counts: TopbarCounts = { entities: 42, relations: 87, violations: 3 };

/** Live entity/relation/violation counts, shown on every workspace route
 *  (impl-sync 2026-07-31: header refit, binding decision 5A — one identical
 *  global header everywhere, no more Explore-only chrome). Violations is
 *  clickable → Governance's rules tab. */
export const WorkspaceCounts: Story = {
  args: { counts },
  play: async ({ args, canvas, userEvent }) => {
    await expect(
      canvas.getByRole("group", {
        name: "Workspace stats: 87 relations",
      }),
    ).toBeVisible();

    await userEvent.click(canvas.getByRole("button", { name: "3 violations" }));
    await expect(args.onViolationsClick).toHaveBeenCalledOnce();

    await userEvent.click(canvas.getByRole("button", { name: "42 entities" }));
    await expect(args.onEntitiesClick).toHaveBeenCalledOnce();
  },
};

/** No stats query landed yet — the strip just doesn't render (degrades like
 *  the bell does on a failed fetch). */
export const CountsPending: Story = {
  args: { counts: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("group", { name: /Workspace stats/ })).toBeNull();
  },
};

/** The global "New" menu — all six create actions, reachable from every route. */
export const NewMenu: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "New" }));
    await userEvent.click(canvas.getByRole("button", { name: "New proposal" }));
    await expect(args.newActions.onNewProposal).toHaveBeenCalledOnce();

    await userEvent.click(canvas.getByRole("button", { name: "New" }));
    await userEvent.click(canvas.getByRole("button", { name: "New entity" }));
    await expect(args.newActions.onNewEntity).toHaveBeenCalledOnce();

    await userEvent.click(canvas.getByRole("button", { name: "New" }));
    await userEvent.click(canvas.getByRole("button", { name: "New relationship" }));
    await expect(args.newActions.onNewRelationship).toHaveBeenCalledOnce();

    await userEvent.click(canvas.getByRole("button", { name: "New" }));
    await userEvent.click(canvas.getByRole("button", { name: "New type" }));
    await expect(args.newActions.onNewType).toHaveBeenCalledOnce();

    await userEvent.click(canvas.getByRole("button", { name: "New" }));
    await userEvent.click(canvas.getByRole("button", { name: "New rule" }));
    await expect(args.newActions.onNewRule).toHaveBeenCalledOnce();

    await userEvent.click(canvas.getByRole("button", { name: "New" }));
    await userEvent.click(canvas.getByRole("button", { name: "New term" }));
    await expect(args.newActions.onNewTerm).toHaveBeenCalledOnce();
  },
};

/** Clicking ⌘K search bar requests the command palette. */
export const PaletteTrigger: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: /Search, ask, or jump to/ }),
    );
    await expect(args.onPaletteOpen).toHaveBeenCalledOnce();
  },
};

/** Bell opens the notification flyout; a row navigates and closes it. */
export const NotificationFlyoutOpen: Story = {
  args: { unreadCount: 3 },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Notifications/ }));
    await expect(args.onNotificationOpen).toHaveBeenCalledOnce();
    const flyout = canvas.getByRole("dialog", { name: "Notifications" });
    await expect(flyout).toBeVisible();

    await userEvent.click(canvas.getByRole("button", { name: /AI budget at 80%/ }));
    await expect(args.onNotificationNavigate).toHaveBeenCalledWith("budget-80");
    await expect(
      canvas.queryByRole("dialog", { name: "Notifications" }),
    ).not.toBeInTheDocument();

    // reopen — the footer action closes and requests the notifications page
    await userEvent.click(canvas.getByRole("button", { name: /Notifications/ }));
    await userEvent.click(canvas.getByRole("button", { name: "View all notifications" }));
    await expect(args.onViewAllNotifications).toHaveBeenCalledOnce();
    await expect(
      canvas.queryByRole("dialog", { name: "Notifications" }),
    ).not.toBeInTheDocument();
  },
};

/** Avatar opens the user menu with profile and sign-out. */
export const UserMenuOpen: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Account" }));
    await expect(canvas.getByRole("menu", { name: "Account" })).toBeVisible();
    await expect(canvas.getByText("gareth@bellbird.coffee")).toBeVisible();

    await userEvent.click(canvas.getByRole("menuitem", { name: "Sign out" }));
    await expect(args.onSignOut).toHaveBeenCalledOnce();
    await expect(canvas.queryByRole("menu", { name: "Account" })).not.toBeInTheDocument();

    // reopen — profile item closes the menu and fires its callback
    await userEvent.click(canvas.getByRole("button", { name: "Account" }));
    await userEvent.click(
      canvas.getByRole("menuitem", { name: "Profile & preferences" }),
    );
    await expect(args.onProfile).toHaveBeenCalledOnce();
  },
};

/** Arrow keys cycle menu items (wrapping); Esc closes and refocuses trigger. */
export const KeyboardNavigation: Story = {
  play: async ({ canvas, userEvent }) => {
    const trigger = canvas.getByRole("button", { name: "Account" });
    await userEvent.click(trigger);

    const profile = canvas.getByRole("menuitem", {
      name: "Profile & preferences",
    });
    const signOut = canvas.getByRole("menuitem", { name: "Sign out" });
    await waitFor(() => expect(profile).toHaveFocus());

    await userEvent.keyboard("{ArrowDown}");
    await expect(signOut).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}"); // wraps to the top
    await expect(profile).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}"); // wraps to the bottom
    await expect(signOut).toHaveFocus();
    await userEvent.keyboard("a"); // ignored key — focus stays put
    await expect(signOut).toHaveFocus();

    await userEvent.keyboard("{Escape}");
    await expect(canvas.queryByRole("menu", { name: "Account" })).not.toBeInTheDocument();
    await expect(trigger).toHaveFocus();
  },
};

/** Esc inside the notification flyout closes it and refocuses the bell. */
export const FlyoutKeyboardClose: Story = {
  args: { unreadCount: 3 },
  play: async ({ canvas, userEvent }) => {
    const bell = canvas.getByRole("button", { name: /Notifications/ });
    await userEvent.click(bell);
    await waitFor(() =>
      expect(
        canvas.getByRole("button", {
          name: /DatasetClassificationShape violation/,
        }),
      ).toHaveFocus(),
    );

    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("button", { name: /Menu refresh Q3/ })).toHaveFocus();

    await userEvent.keyboard("{Escape}");
    await expect(
      canvas.queryByRole("dialog", { name: "Notifications" }),
    ).not.toBeInTheDocument();
    await expect(bell).toHaveFocus();

    // activating the trigger while open toggles the flyout closed
    // (fireEvent: keyboard activation path — a mouse click lands on the backdrop)
    await fireEvent.click(bell);
    await expect(canvas.getByRole("dialog", { name: "Notifications" })).toBeVisible();
    await fireEvent.click(bell);
    await expect(
      canvas.queryByRole("dialog", { name: "Notifications" }),
    ).not.toBeInTheDocument();
  },
};
