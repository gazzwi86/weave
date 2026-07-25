"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";
import { Icon, type IconName } from "@ui/atoms/Icon";

/**
 * NotificationsPage — the mock's `#sub-notifications` list organism: tab
 * filters (config-driven), "Mark all read", and `.notif-row`s with an icon
 * chip, unread accent dot and a navigate callback. Read state lives in the
 * data (container-owned); the active tab is internal UI state.
 */
export type NotificationTone = "model" | "build" | "member" | "danger" | "warn";

export interface PageNotification {
  id: string;
  /** Matched against tab ids (mock: approval / budget / system). */
  category: string;
  read: boolean;
  title: string;
  body: string;
  /** Source area, e.g. "Governance · Rules". */
  context: string;
  when: string;
  icon: IconName;
  tone?: NotificationTone;
}

export interface NotificationTab {
  /** "all" and "unread" are built-in filters; anything else matches `category`. */
  id: string;
  label: string;
}

export interface NotificationsPageProps {
  notifications: readonly PageNotification[];
  /** e.g. All / Unread / Approvals / Budget / System. First tab is the default. */
  tabs: readonly NotificationTab[];
  onNavigate: (id: string) => void;
  onMarkAllRead: () => void;
}

/** Icon-chip hues (mock `.ni.c-*` + inline danger/warn). */
const TONE_CLASSES: Record<NotificationTone, string> = {
  model: "text-accent",
  build: "text-kind-system",
  member: "text-kind-actor",
  danger: "text-danger",
  warn: "text-warn",
};

export function matchesTab(
  n: PageNotification,
  tabId: string | undefined,
): boolean {
  if (tabId === undefined || tabId === "all") return true;
  if (tabId === "unread") return !n.read;
  return n.category === tabId;
}

export function NotificationsPage({
  notifications,
  tabs,
  onNavigate,
  onMarkAllRead,
}: Readonly<NotificationsPageProps>) {
  const [activeTab, setActiveTab] = useState(tabs.at(0)?.id);
  const visible = notifications.filter((n) => matchesTab(n, activeTab));

  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Filter notifications"
          className="flex gap-[22px] border-b border-border"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={tab.id === activeTab}
              className={cx(
                "cursor-pointer border-b-2 bg-transparent px-0.5 py-[9px] text-md font-medium transition-colors duration-150",
                tab.id === activeTab
                  ? "border-accent text-text"
                  : "border-transparent text-text-muted hover:text-text",
              )}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <Button className="flex-none" onClick={onMarkAllRead}>
          Mark all read
        </Button>
      </div>

      <div className="mt-4 overflow-hidden rounded-lg border border-border bg-surface">
        {visible.length === 0 ? (
          <div className="px-5 py-[34px] text-center text-md text-text-muted">
            Nothing here — you&rsquo;re all caught up.
          </div>
        ) : (
          visible.map((n) => (
            <button
              key={n.id}
              type="button"
              className="flex w-full cursor-pointer gap-2.5 border-b border-border-soft px-4 py-3 text-left transition-colors duration-150 last:border-b-0 hover:bg-hover"
              onClick={() => onNavigate(n.id)}
            >
              <span
                className={cx(
                  "flex h-7 w-7 flex-none items-center justify-center rounded-lg border border-border-strong bg-raised",
                  n.tone !== undefined && TONE_CLASSES[n.tone],
                )}
              >
                <Icon name={n.icon} size={14} />
              </span>
              <span className="flex-1 text-md leading-[1.45] text-text-muted">
                {!n.read && <span className="sr-only">Unread: </span>}
                <b className="font-semibold text-text">{n.title}</b> — {n.body}
                <span className="mt-0.5 block text-sm text-text-subtle">
                  {n.context} · {n.when}
                </span>
              </span>
              <span
                aria-hidden
                className={cx(
                  "mt-1.5 h-[7px] w-[7px] flex-none rounded-full transition-colors duration-200",
                  n.read ? "bg-transparent" : "bg-accent",
                )}
              />
            </button>
          ))
        )}
      </div>
    </div>
  );
}
