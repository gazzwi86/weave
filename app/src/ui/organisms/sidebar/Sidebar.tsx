"use client";

import type { ReactNode } from "react";

import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";

/**
 * Sidebar — the mock's `.sidebar`: 232px contextual nav with grouped items
 * (`.sb-group` / `.sb-group-label` / `.sb-item`), a collapse button in the
 * head (`.panel-toggle`) and an animated collapsed state (width → 0).
 * Fully controlled: `activeId` + `onSelect`, `collapsed` + `onToggleCollapse`.
 */
export interface SidebarItem {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Pill after the label (mock `.pill`) — e.g. a count. */
  badge?: string;
  disabled?: boolean;
}

export interface SidebarGroup {
  label?: string;
  items: readonly SidebarItem[];
  /** Extra content under the items — e.g. a NavTree for the Wiki group. */
  slot?: ReactNode;
}

export interface SidebarProps {
  title: string;
  groups: readonly SidebarGroup[];
  /** Controlled active item id. */
  activeId?: string;
  onSelect: (id: string) => void;
  collapsed?: boolean;
  onToggleCollapse: () => void;
}

const ITEM_BASE =
  "mb-px flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-md whitespace-nowrap transition-colors duration-150 ease-out";

const ITEM_STATE = {
  active: "bg-accent-soft font-semibold text-accent",
  idle: "cursor-pointer text-text-muted hover:bg-hover hover:text-text",
  disabled: "cursor-not-allowed text-text-subtle",
};

const stateOf = (item: SidebarItem, activeId?: string) => {
  if (item.disabled) return ITEM_STATE.disabled;
  return item.id === activeId ? ITEM_STATE.active : ITEM_STATE.idle;
};

function SidebarItemButton({
  item,
  activeId,
  onSelect,
}: Readonly<{
  item: SidebarItem;
  activeId?: string;
  onSelect: (id: string) => void;
}>) {
  const active = item.id === activeId;
  return (
    <button
      type="button"
      disabled={item.disabled}
      aria-current={active ? "page" : undefined}
      onClick={() => onSelect(item.id)}
      className={`${ITEM_BASE} ${stateOf(item, activeId)}`}
    >
      {item.icon ? (
        <span className={`flex-none ${active ? "opacity-100" : "opacity-75"}`}>
          {item.icon}
        </span>
      ) : null}
      <span className="flex-1 truncate text-left">{item.label}</span>
      {item.badge ? (
        <span className="flex-none rounded-full border border-border-strong bg-overlay px-1.5 py-px text-xs font-semibold tracking-[.02em] text-text-subtle">
          {item.badge}
        </span>
      ) : null}
    </button>
  );
}

export function Sidebar({
  title,
  groups,
  activeId,
  onSelect,
  collapsed = false,
  onToggleCollapse,
}: Readonly<SidebarProps>) {
  return (
    <nav
      aria-label="Section"
      inert={collapsed}
      className={`h-full flex-none overflow-x-hidden overflow-y-auto bg-surface transition-[width,opacity,padding] duration-200 ease-out ${
        collapsed
          ? "w-0 p-0 opacity-0"
          : "w-[232px] border-r border-border px-3 py-4 opacity-100"
      }`}
    >
      <div className="flex items-center justify-between px-2 pb-3">
        <div className="text-sm font-semibold tracking-[.08em] whitespace-nowrap uppercase text-text-subtle">
          {title}
        </div>
        <IconButton
          size="sm"
          aria-label="Hide sidebar"
          title="Hide sidebar (⌘\)"
          onClick={onToggleCollapse}
          className="flex-none"
        >
          <Icon name="panel-close" size={17} />
        </IconButton>
      </div>
      {groups.map((group, index) => (
        <div key={group.label ?? `group-${String(index)}`} className="mb-4">
          {group.label ? (
            <div className="mb-1.5 px-2 text-sm font-medium tracking-[.06em] whitespace-nowrap uppercase text-text-subtle">
              {group.label}
            </div>
          ) : null}
          {group.items.map((item) => (
            <SidebarItemButton
              key={item.id}
              item={item}
              activeId={activeId}
              onSelect={onSelect}
            />
          ))}
          {group.slot}
        </div>
      ))}
    </nav>
  );
}
