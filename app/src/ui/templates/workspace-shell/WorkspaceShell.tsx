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

import { RAIL_SECTIONS, type SidebarConfig } from "./workspaceNav";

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
  /** The global "New" menu's six create actions — see Topbar.tsx. */
  newActions: TopbarNewActions;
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
  newActions,
  onNotificationNavigate,
  onViewAllNotifications,
  onMarkAllRead,
  onProfile,
  onSignOut,
  children,
}: Readonly<WorkspaceShellProps>) {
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
            newActions={newActions}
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
