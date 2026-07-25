"use client";

import { Fragment, useEffect, useRef } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon, type IconName } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import { handleMenuKeyDown } from "@ui/molecules/topbar-shared/menuKeyNav";

/** Icon-box hue, matching the mock's `.ni` color classes. */
export type NotificationTone = "accent" | "danger" | "warn" | "build" | "member";

const TONE_CLASSES: Record<NotificationTone, string> = {
  accent: "text-accent",
  danger: "text-danger",
  warn: "text-warn",
  build: "text-kind-system",
  member: "text-kind-actor",
};

export interface NotificationItem {
  id: string;
  icon: IconName;
  tone: NotificationTone;
  /** Bold lead-in of the row. */
  title: string;
  /** Muted remainder after the em-dash. */
  body: string;
  when: string;
  read: boolean;
}

export interface NotificationGroup {
  /** Day bucket label, e.g. "Today". */
  label: string;
  items: readonly NotificationItem[];
}

export interface NotificationFlyoutProps {
  groups: readonly NotificationGroup[];
  onNavigate: (id: string) => void;
  onViewAll: () => void;
  onMarkAllRead: () => void;
  onClose: () => void;
}

/**
 * The mock's notifications flyout: glass panel with header (mark-all-read,
 * close), day-grouped rows with unread dots, and a view-all footer.
 * Focus lands on the first row on open; ArrowUp/Down cycle rows, Esc closes.
 */
export function NotificationFlyout({
  groups,
  onNavigate,
  onViewAll,
  onMarkAllRead,
  onClose,
}: Readonly<NotificationFlyoutProps>) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[data-menu-item]")?.focus();
  }, []);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Notifications"
      className="glass flex max-h-[560px] w-[380px] flex-col overflow-hidden"
      onKeyDown={(event) => handleMenuKeyDown(event, onClose)}
    >
      <div className="flex items-center gap-2.5 border-b border-border-soft px-4 py-3.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-[8px] bg-accent-gradient text-on-accent">
          <Icon name="bell" strokeWidth={2} />
        </span>
        <span className="flex-1 text-md font-semibold text-text">Notifications</span>
        <Button variant="ghost" size="sm" onClick={onMarkAllRead} className="shrink-0">
          <Icon name="check-all" size={12} strokeWidth={2} />
          Mark all read
        </Button>
        <IconButton size="sm" onClick={onClose} aria-label="Close" className="shrink-0">
          <Icon name="x" size={14} strokeWidth={2} />
        </IconButton>
      </div>

      <div className="flex-1 overflow-y-auto">
        {groups.map((group) => (
          <Fragment key={group.label}>
            <div className="px-4 pb-1 pt-2.5 text-xs uppercase tracking-[0.06em] text-text-subtle">
              {group.label}
            </div>
            {group.items.map((item) => (
              <button
                key={item.id}
                type="button"
                data-menu-item
                onClick={() => onNavigate(item.id)}
                className="flex w-full cursor-pointer gap-2.5 border-b border-border-soft px-4 py-3 text-left text-md outline-none transition-colors hover:bg-hover focus-visible:bg-hover"
              >
                <span
                  className={`flex size-7 shrink-0 items-center justify-center rounded-[8px] border border-border-strong bg-raised ${TONE_CLASSES[item.tone]}`}
                >
                  <Icon name={item.icon} size={14} />
                </span>
                <span className="flex-1 leading-[1.45] text-text-muted">
                  <b className="font-semibold text-text">{item.title}</b> — {item.body}
                  <span className="mt-0.5 block text-sm text-text-subtle">
                    {item.when}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className={`mt-1.5 size-[7px] shrink-0 rounded-full ${item.read ? "bg-transparent" : "bg-accent"}`}
                />
              </button>
            ))}
          </Fragment>
        ))}
      </div>

      <button
        type="button"
        onClick={onViewAll}
        className="cursor-pointer border-t border-border-soft px-4 py-2.5 text-md font-semibold text-accent transition-colors hover:bg-hover"
      >
        View all notifications
      </button>
    </div>
  );
}
