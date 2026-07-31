"use client";

import { Fragment, useRef, useState, type ReactNode } from "react";

import { Avatar } from "@ui/atoms/Avatar";
import { cx } from "@ui/atoms/cx";
import { Icon, type IconName } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import { Kbd } from "@ui/atoms/Kbd";
import {
  NotificationFlyout,
  type NotificationGroup,
} from "@ui/molecules/topbar-notifications/NotificationFlyout";
import { UserMenu, type TopbarUser } from "@ui/molecules/topbar-user-menu/UserMenu";

type OpenMenu = "notifications" | "user";

/** Live entities/relations/violations counts, shown on every workspace route
 *  (impl-sync 2026-07-31: header refit, prototype.html's "canvas-first shell"
 *  widened to a global header, binding decision 5A — one identical
 *  header everywhere, no more Explore-only chrome). `undefined` while the
 *  stats query hasn't landed yet; the strip just doesn't render meanwhile,
 *  same as the bell degrades to an empty flyout on a failed fetch. The mock's
 *  fourth "published" cell is parked in the mock, not built — mirrored as-is
 *  rather than invented back in. */
export interface TopbarCounts {
  entities: number;
  relations: number;
  violations: number;
}

/** The global "New" menu's six create actions — each routes to the surface
 *  that already owns that create flow (proposal drawer on /versions, entity/
 *  relationship on Explore, type drawer on /types, rule drawer on Governance,
 *  term drawer on /glossary), via the same `?newX=` query-token convention
 *  WorkspaceChrome already used for New entity/New relationship. */
export interface TopbarNewActions {
  onNewProposal: () => void;
  onNewEntity: () => void;
  onNewRelationship: () => void;
  onNewType: () => void;
  onNewRule: () => void;
  onNewTerm: () => void;
}

export interface TopbarProps {
  /** Optional control before the breadcrumb — e.g. the sidebar expand button. */
  leading?: ReactNode;
  /** Crumbs in order; the first (section) renders emphasized, as in the mock. */
  breadcrumb: readonly string[];
  /** Derived by the container from notifications data — shows the bell dot when `> 0`. */
  unreadCount: number;
  user: TopbarUser;
  notifications: readonly NotificationGroup[];
  onPaletteOpen: () => void;
  /** Fired when the notification flyout opens. */
  onNotificationOpen?: () => void;
  onNotificationNavigate: (id: string) => void;
  onViewAllNotifications: () => void;
  onMarkAllRead: () => void;
  onProfile: () => void;
  onSignOut: () => void;
  counts?: TopbarCounts;
  /** Violations count → Governance's rules tab, where they're explained. */
  onViolationsClick: () => void;
  newActions: TopbarNewActions;
  /**
   * Which "New" menu entries the signed-in role may not use — `true` HIDES that
   * entry entirely, the one deliberate exception to "visible, disabled, with a
   * reason" (.SPEC.md §2 RBAC): the global create menu is a discovery surface on
   * every route, and a Reader is never getting past the base 403 for any of it,
   * so six always-disabled rows would just be six rows of noise. Plain data —
   * this organism does not import `Gates`/`Capability`; the template
   * (`WorkspaceShell.tsx`) computes this via `newActionReasons` and maps it onto
   * these keys. `undefined`/omitted key ⇒ visible.
   */
  hiddenNewActions?: Partial<Record<keyof TopbarNewActions, boolean>>;
}

const COUNT_LABELS: readonly {
  key: keyof TopbarCounts;
  label: string;
  tone?: string;
}[] = [
  { key: "entities", label: "entities" },
  { key: "relations", label: "relations" },
  { key: "violations", label: "violations", tone: "text-danger" },
];

function ExploreCounts({
  counts,
  onViolationsClick,
}: Readonly<{ counts: TopbarCounts; onViolationsClick: () => void }>) {
  return (
    <div
      role="group"
      aria-label={`Workspace stats: ${String(counts.entities)} entities, ${String(counts.relations)} relations, ${String(counts.violations)} violations`}
      className="mr-1 flex items-center gap-3.5 border-r border-border-strong pr-3.5"
    >
      {COUNT_LABELS.map(({ key, label, tone }) =>
        key === "violations" ? (
          <button
            key={key}
            type="button"
            title="Open the rules that are failing"
            className="flex cursor-pointer items-baseline gap-1"
            onClick={onViolationsClick}
          >
            <span className={cx("font-mono text-sm font-semibold text-text", tone)}>
              {counts[key]}
            </span>
            <span className="text-2xs tracking-[.04em] text-text-subtle uppercase">
              {label}
            </span>
          </button>
        ) : (
          <span key={key} aria-hidden className="flex items-baseline gap-1">
            <span className={cx("font-mono text-sm font-semibold text-text", tone)}>
              {counts[key]}
            </span>
            <span className="text-2xs tracking-[.04em] text-text-subtle uppercase">
              {label}
            </span>
          </span>
        ),
      )}
    </div>
  );
}

const NEW_MENU_ITEMS: readonly {
  key: keyof TopbarNewActions;
  label: string;
  icon: IconName;
}[] = [
  { key: "onNewProposal", label: "New proposal", icon: "git" },
  { key: "onNewEntity", label: "New entity", icon: "graph" },
  { key: "onNewRelationship", label: "New relationship", icon: "git" },
  { key: "onNewType", label: "New type", icon: "graph" },
  { key: "onNewRule", label: "New rule", icon: "shield" },
  { key: "onNewTerm", label: "New term", icon: "scroll" },
];

function NewMenu({
  actions,
  hidden,
}: Readonly<{
  actions: TopbarNewActions;
  hidden?: Partial<Record<keyof TopbarNewActions, boolean>>;
}>) {
  const [menuOpen, setMenuOpen] = useState(false);
  const items = NEW_MENU_ITEMS.filter(({ key }) => hidden?.[key] !== true);
  // A Reader holds none of the six create permissions — the whole button goes,
  // rather than opening onto an empty menu.
  if (items.length === 0) return null;
  return (
    <div className="relative flex-none">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        className="bg-accent-gradient flex h-8 cursor-pointer items-center gap-1.5 rounded-[7px] px-3 text-md font-semibold text-on-accent transition-[filter] hover:brightness-110"
        onClick={() => {
          setMenuOpen((open) => !open);
        }}
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          aria-hidden
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
        New
        <Icon name="chevron-down" size={12} />
      </button>
      {menuOpen && (
        <div className="glass absolute top-10 right-0 z-[81] w-[220px] py-1.5">
          {items.map(({ key, label, icon }) => (
            <button
              key={key}
              type="button"
              className="flex w-full cursor-pointer items-center gap-2 px-3.5 py-[7px] text-left text-md text-text-muted transition-colors hover:bg-hover hover:text-text"
              onClick={() => {
                setMenuOpen(false);
                actions[key]();
              }}
            >
              <Icon name={icon} size={13} />
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The mock's 48px `.topbar`: breadcrumb, ⌘K palette trigger with the brand
 * gradient ring, notification bell (unread dot + flyout) and avatar menu.
 * No help button, no company/theme switchers — removed by design.
 */
export function Topbar({
  leading,
  breadcrumb,
  unreadCount,
  user,
  notifications,
  onPaletteOpen,
  onNotificationOpen,
  onNotificationNavigate,
  onViewAllNotifications,
  onMarkAllRead,
  onProfile,
  onSignOut,
  counts,
  onViolationsClick,
  newActions,
  hiddenNewActions,
}: Readonly<TopbarProps>) {
  const [open, setOpen] = useState<OpenMenu | null>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const avatarRef = useRef<HTMLButtonElement>(null);

  /** Close whichever flyout is open and return focus to its trigger. */
  const close = () => {
    (open === "notifications" ? bellRef : avatarRef).current?.focus();
    setOpen(null);
  };

  const toggle = (menu: OpenMenu) => {
    if (open === menu) {
      close();
      return;
    }
    setOpen(menu);
    if (menu === "notifications") onNotificationOpen?.();
  };

  return (
    <header className="relative z-[60] flex h-12 shrink-0 items-center gap-4 border-b border-border bg-bg px-4">
      <div className="flex w-80 min-w-0 shrink-0 items-center gap-2">
        {leading}
        <nav
          aria-label="Breadcrumb"
          className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap text-md text-text-muted"
        >
          {breadcrumb.map((label, index) => (
            <Fragment key={label}>
              {index > 0 && <span className="text-text-subtle">/</span>}
              <span className={index === 0 ? "font-medium text-text" : undefined}>
                {label}
              </span>
            </Fragment>
          ))}
        </nav>
      </div>

      <div className="flex min-w-0 flex-1 justify-center">
        <button
          type="button"
          onClick={onPaletteOpen}
          className="flex h-8 w-[440px] max-w-full cursor-pointer items-center gap-2 rounded-full border border-transparent px-3 text-md text-text-subtle transition-shadow [background:linear-gradient(var(--color-raised),var(--color-raised))_padding-box,var(--background-image-brand-gradient)_border-box] hover:shadow-[0_0_18px_rgba(34,211,238,0.18)]"
        >
          <span className="opacity-70">
            <Icon name="search" size={14} strokeWidth={2} />
          </span>
          <span className="flex-1 text-left">Search, ask, or jump to…</span>
          <Kbd>⌘K</Kbd>
        </button>
      </div>

      <div className="flex w-fit min-w-80 shrink-0 items-center justify-end gap-2">
        {counts !== undefined && (
          <ExploreCounts counts={counts} onViolationsClick={onViolationsClick} />
        )}
        <NewMenu actions={newActions} hidden={hiddenNewActions} />
        <IconButton
          ref={bellRef}
          aria-label={
            unreadCount > 0
              ? `Notifications (${String(unreadCount)} unread)`
              : "Notifications"
          }
          aria-haspopup="dialog"
          aria-expanded={open === "notifications"}
          onClick={() => toggle("notifications")}
          active={open === "notifications"}
          showDot={unreadCount > 0}
        >
          <Icon name="bell" size={17} />
        </IconButton>
        <button
          ref={avatarRef}
          type="button"
          aria-label="Account"
          aria-haspopup="menu"
          aria-expanded={open === "user"}
          onClick={() => toggle("user")}
          className={`cursor-pointer rounded-full transition-shadow hover:shadow-[0_0_0_2px_var(--color-bg),0_0_0_4px_var(--color-accent)] ${
            open === "user"
              ? "shadow-[0_0_0_2px_var(--color-bg),0_0_0_4px_var(--color-accent)]"
              : ""
          }`}
        >
          <Avatar variant="user" name={user.name} size={30} />
        </button>
      </div>

      {open && (
        <>
          <div aria-hidden="true" className="fixed inset-0 z-[80]" onClick={close} />
          <div
            className={`absolute top-[52px] z-[81] ${
              open === "notifications" ? "right-14" : "right-4"
            }`}
          >
            {open === "notifications" ? (
              <NotificationFlyout
                groups={notifications}
                onNavigate={(id) => {
                  close();
                  onNotificationNavigate(id);
                }}
                onViewAll={() => {
                  close();
                  onViewAllNotifications();
                }}
                onMarkAllRead={onMarkAllRead}
                onClose={close}
              />
            ) : (
              <UserMenu
                user={user}
                onProfile={() => {
                  close();
                  onProfile();
                }}
                onSignOut={() => {
                  close();
                  onSignOut();
                }}
                onClose={close}
              />
            )}
          </div>
        </>
      )}
    </header>
  );
}
