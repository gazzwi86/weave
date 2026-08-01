"use client";

import type { ReactNode } from "react";

import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import { WeaveMark } from "@ui/atoms/WeaveMark";
import type { NotificationGroup } from "@ui/molecules/topbar-notifications/NotificationFlyout";
import type { TopbarUser } from "@ui/molecules/topbar-user-menu/UserMenu";
import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";
import { Rail } from "@ui/organisms/rail/Rail";
import { Sidebar } from "@ui/organisms/sidebar/Sidebar";
import {
  Topbar,
  type TopbarCounts,
  type TopbarNewActions,
} from "@ui/organisms/topbar/Topbar";

export type { TopbarCounts, TopbarNewActions };
import { AppShell } from "@ui/templates/app-shell/AppShell";

import { newActionReasons, type Gates, type NewActionKey } from "../permissions";
import { RAIL_SECTIONS, type SidebarConfig } from "./workspaceNav";

/** `NewActionKey` (permissions.ts) → the `TopbarNewActions` key it gates. Lives
 * here, not in `permissions.ts`, because it is Topbar-shaped, not gate-shaped —
 * the template is the one layer allowed to know both vocabularies. */
const NEW_ACTION_TO_TOPBAR_KEY: Record<NewActionKey, keyof TopbarNewActions> = {
  proposal: "onNewProposal",
  entity: "onNewEntity",
  relationship: "onNewRelationship",
  type: "onNewType",
  rule: "onNewRule",
  term: "onNewTerm",
};

/* Containers may not import molecules directly — the notification types are
   part of this template's public API. */
export type {
  NotificationGroup as WorkspaceNotificationGroup,
  NotificationItem as WorkspaceNotificationItem,
} from "@ui/molecules/topbar-notifications/NotificationFlyout";

/**
 * WorkspaceShell — the whole signed-in chrome, composed from the real
 * organisms: AppShell frame + Rail + Sidebar + Topbar + ToastProvider.
 * Pure presentation: navigation state, notification data and the unread count
 * arrive via props; containers own routing and data fetching.
 */
export interface WorkspaceShellProps {
  /** Active rail section id (e.g. "constitution"). */
  activeSectionId: string;
  /** Active sidebar item id (e.g. "explore"). */
  activeItemId?: string;
  sidebar: SidebarConfig;
  breadcrumb: readonly string[];
  user: TopbarUser;
  unreadCount: number;
  notifications: readonly NotificationGroup[];
  onNavigateSection: (id: string) => void;
  onSelectItem: (id: string) => void;
  onPaletteOpen: () => void;
  /** Live entities/relations/violations counts, shown on every route — see Topbar.tsx. */
  counts?: TopbarCounts;
  /** Violations count → Governance's rules tab. */
  onViolationsClick: () => void;
  /** Entities count → the Entities list. */
  onEntitiesClick: () => void;
  /** The global "New" menu's six create actions — see Topbar.tsx. */
  newActions: TopbarNewActions;
  /**
   * Reasons the signed-in role may not act, per `useGates()`. The New menu is
   * the one surface that HIDES ungranted entries rather than disabling them
   * (see `TopbarProps.hiddenNewActions`'s doc comment) — every other gated
   * control in the app stays visible-and-disabled.
   */
  gates?: Gates;
  onNotificationNavigate: (id: string) => void;
  onViewAllNotifications: () => void;
  onMarkAllRead: () => void;
  onProfile: () => void;
  onSignOut: () => void;
  children: ReactNode;
}

export function WorkspaceShell({
  activeSectionId,
  activeItemId,
  sidebar,
  breadcrumb,
  user,
  unreadCount,
  notifications,
  onNavigateSection,
  onSelectItem,
  onPaletteOpen,
  counts,
  onViolationsClick,
  onEntitiesClick,
  newActions,
  gates = {},
  onNotificationNavigate,
  onViewAllNotifications,
  onMarkAllRead,
  onProfile,
  onSignOut,
  children,
}: Readonly<WorkspaceShellProps>) {
  const reasons = newActionReasons(gates);
  const hiddenNewActions: Partial<Record<keyof TopbarNewActions, boolean>> =
    Object.fromEntries(
      (Object.keys(NEW_ACTION_TO_TOPBAR_KEY) as NewActionKey[]).map((key) => [
        NEW_ACTION_TO_TOPBAR_KEY[key],
        reasons[key] !== undefined,
      ]),
    );
  return (
    <ToastProvider>
      <AppShell
        rail={
          <Rail
            sections={RAIL_SECTIONS}
            activeId={activeSectionId}
            onNavigate={onNavigateSection}
            logo={<WeaveMark />}
          />
        }
        sidebar={({ toggleSidebar }) => (
          <Sidebar
            title={sidebar.title}
            groups={sidebar.groups}
            activeId={activeItemId}
            onSelect={onSelectItem}
            onToggleCollapse={toggleSidebar}
          />
        )}
        topbar={({ sidebarCollapsed, toggleSidebar }) => (
          <Topbar
            leading={
              sidebarCollapsed ? (
                <IconButton
                  size="sm"
                  aria-label="Show sidebar"
                  title="Show sidebar (⌘\)"
                  onClick={toggleSidebar}
                  className="flex-none"
                >
                  <Icon name="panel-open" size={17} />
                </IconButton>
              ) : undefined
            }
            breadcrumb={breadcrumb}
            unreadCount={unreadCount}
            user={user}
            notifications={notifications}
            onPaletteOpen={onPaletteOpen}
            counts={counts}
            onViolationsClick={onViolationsClick}
            onEntitiesClick={onEntitiesClick}
            newActions={newActions}
            hiddenNewActions={hiddenNewActions}
            onNotificationNavigate={onNotificationNavigate}
            onViewAllNotifications={onViewAllNotifications}
            onMarkAllRead={onMarkAllRead}
            onProfile={onProfile}
            onSignOut={onSignOut}
          />
        )}
      >
        {children}
      </AppShell>
    </ToastProvider>
  );
}
