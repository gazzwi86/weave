"use client";

import { useRef } from "react";
import type { KeyboardEvent } from "react";

import { cx } from "@ui/atoms/cx";

/**
 * Tabs — the mock's `.tabs` underline strip as a proper WAI-ARIA tablist:
 * roving tabindex, Left/Right/Home/End move focus and select (automatic
 * activation), accent underline on the active tab. Controlled via
 * `activeId` + `onChange`.
 */
export interface TabItem {
  id: string;
  label: string;
  /** id of the tabpanel this tab controls, if one exists in the page. */
  panelId?: string;
}

export interface TabsProps {
  tabs: readonly TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  /** Accessible name for the tablist. */
  label?: string;
  className?: string;
}

export function Tabs({
  tabs,
  activeId,
  onChange,
  label,
  className,
}: Readonly<TabsProps>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeIndex = Math.max(
    0,
    tabs.findIndex((tab) => tab.id === activeId),
  );

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = tabs.length - 1;
    let next: number;
    switch (event.key) {
      case "ArrowRight":
        next = index === last ? 0 : index + 1;
        break;
      case "ArrowLeft":
        next = index === 0 ? last : index - 1;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = last;
        break;
      default:
        return;
    }
    event.preventDefault();
    refs.current[next]?.focus();
    onChange(tabs[next].id);
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      className={cx("flex gap-[22px] border-b border-border mb-5", className)}
    >
      {tabs.map((tab, index) => {
        const selected = index === activeIndex;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={tab.panelId}
            tabIndex={selected ? 0 : -1}
            onClick={() => {
              onChange(tab.id);
            }}
            onKeyDown={(event) => {
              onKeyDown(event, index);
            }}
            className={cx(
              "px-0.5 py-[9px] text-md font-medium bg-transparent border-b-2 cursor-pointer transition-colors duration-150",
              selected
                ? "text-text border-accent"
                : "text-text-muted border-transparent hover:text-text",
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
