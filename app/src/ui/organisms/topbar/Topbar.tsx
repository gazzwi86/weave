"use client";

import { Fragment, useRef, useState, type ReactNode } from "react";

import { Avatar } from "@ui/atoms/Avatar";
import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import { Kbd } from "@ui/atoms/Kbd";
import {
  NotificationFlyout,
  type NotificationGroup,
} from "@ui/molecules/topbar-notifications/NotificationFlyout";
import { UserMenu, type TopbarUser } from "@ui/molecules/topbar-user-menu/UserMenu";

type OpenMenu = "notifications" | "user";

/** Explore's live counts + New-entity/New-relationship triggers — only supplied
 *  while the workspace is on the Explore route (impl-sync 2026-07-31: header
 *  refit, prototype.html `refit: canvas-first shell` — counts and the
 *  New-entity control moved here from ExploreTemplate's KPI strip and
 *  CanvasDock respectively). Entities/relations/violations only: the mock's
 *  fourth "published" cell is parked there too (see fillTopKpis() comment) —
 *  mirrored as-is rather than invented back in. */
export interface TopbarExploreControls {
  counts: { entities: number; relations: number; violations: number };
  onNewEntity: () => void;
  onNewRelationship: () => void;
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
  explore?: TopbarExploreControls;
}

const COUNT_LABELS: readonly {
  key: keyof TopbarExploreControls["counts"];
  label: string;
  tone?: string;
}[] = [
  { key: "entities", label: "entities" },
  { key: "relations", label: "relations" },
  { key: "violations", label: "violations", tone: "text-danger" },
];

function ExploreCounts({
  counts,
}: Readonly<{ counts: TopbarExploreControls["counts"] }>) {
  return (
    <div
      role="group"
      aria-label={`Explore stats: ${String(counts.entities)} entities, ${String(counts.relations)} relations, ${String(counts.violations)} violations`}
      className="mr-1 flex items-center gap-3.5 border-r border-border-strong pr-3.5"
    >
      {COUNT_LABELS.map(({ key, label, tone }) => (
        <span key={key} aria-hidden className="flex items-baseline gap-1">
          <span className={cx("font-mono text-sm font-semibold text-text", tone)}>
            {counts[key]}
          </span>
          <span className="text-2xs tracking-[.04em] text-text-subtle uppercase">
            {label}
          </span>
        </span>
      ))}
    </div>
  );
}

function NewEntityMenu({
  onNewEntity,
  onNewRelationship,
}: Readonly<Pick<TopbarExploreControls, "onNewEntity" | "onNewRelationship">>) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="relative flex-none">
      <div className="glass flex h-8 p-[3px]">
        <button
          type="button"
          className="bg-accent-gradient flex h-full items-center justify-center gap-1.5 rounded-l-[7px] px-3 text-md font-semibold text-on-accent transition-[filter] hover:brightness-110"
          onClick={() => {
            setMenuOpen(false);
            onNewEntity();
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
          New entity
        </button>
        <button
          type="button"
          aria-label="New — more options"
          aria-expanded={menuOpen}
          className="bg-accent-gradient ml-px flex h-full w-6 cursor-pointer items-center justify-center rounded-r-[7px] text-on-accent transition-[filter] hover:brightness-110"
          onClick={() => {
            setMenuOpen((open) => !open);
          }}
        >
          <Icon name="chevron-down" size={12} />
        </button>
      </div>
      {menuOpen && (
        <div className="glass absolute top-10 right-0 z-[81] w-[220px] py-1.5">
          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-2 px-3.5 py-[7px] text-left text-md text-text-muted transition-colors hover:bg-hover hover:text-text"
            onClick={() => {
              setMenuOpen(false);
              onNewEntity();
            }}
          >
            <Icon name="graph" size={13} />
            New entity
          </button>
          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-2 px-3.5 py-[7px] text-left text-md text-text-muted transition-colors hover:bg-hover hover:text-text"
            onClick={() => {
              setMenuOpen(false);
              onNewRelationship();
            }}
          >
            <Icon name="git" size={13} />
            New relationship
          </button>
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
  explore,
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
        {explore !== undefined && (
          <>
            <ExploreCounts counts={explore.counts} />
            <NewEntityMenu
              onNewEntity={explore.onNewEntity}
              onNewRelationship={explore.onNewRelationship}
            />
          </>
        )}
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
