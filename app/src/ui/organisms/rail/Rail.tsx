"use client";

import type { ReactNode } from "react";

/**
 * Rail — the mock's `.icon-rail`: 56px primary nav with a logo slot and one
 * icon button per section (active = accent-soft bg + animated accent bar,
 * hover tooltip). Zero routing: `onNavigate(id)` only.
 */
export interface RailSection {
  id: string;
  label: string;
  icon: ReactNode;
  disabled?: boolean;
}

export interface RailProps {
  sections: readonly RailSection[];
  /** Controlled active section id. */
  activeId?: string;
  onNavigate: (id: string) => void;
  /** Brand mark rendered at the top (mock `.rail-logo`). */
  logo?: ReactNode;
}

const ITEM_BASE =
  "group relative mb-0.5 flex size-10 items-center justify-center rounded-md transition-colors duration-150 ease-out before:absolute before:-left-2 before:w-[3px] before:rounded-[2px] before:bg-accent before:transition-[height,top] before:duration-200 before:ease-out before:content-['']";

const ITEM_STATE = {
  active: "bg-accent-soft text-accent before:top-2 before:h-6",
  idle: "cursor-pointer text-text-muted before:top-1/2 before:h-0 hover:bg-hover hover:text-text",
  disabled: "cursor-not-allowed text-text-subtle before:top-1/2 before:h-0",
};

const stateOf = (section: RailSection, activeId?: string) => {
  if (section.disabled) return ITEM_STATE.disabled;
  return section.id === activeId ? ITEM_STATE.active : ITEM_STATE.idle;
};

export function Rail({
  sections,
  activeId,
  onNavigate,
  logo,
}: Readonly<RailProps>) {
  return (
    <nav
      aria-label="Primary"
      className="flex h-full w-14 flex-none flex-col items-center gap-1 border-r border-border bg-surface py-3"
    >
      {logo ? (
        <div className="mb-4 flex size-8 flex-none items-center justify-center overflow-hidden rounded-md">
          {logo}
        </div>
      ) : null}
      {sections.map((section) => (
        <button
          key={section.id}
          type="button"
          aria-label={section.label}
          aria-current={section.id === activeId ? "page" : undefined}
          disabled={section.disabled}
          onClick={() => onNavigate(section.id)}
          className={`${ITEM_BASE} ${stateOf(section, activeId)}`}
        >
          {section.icon}
          <span
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-12 z-50 -translate-x-1 -translate-y-1/2 rounded-sm border border-border-strong bg-overlay px-2 py-1 text-md font-medium whitespace-nowrap text-text opacity-0 shadow-[0_4px_16px_rgba(0,0,0,.4)] transition-[opacity,translate] duration-150 ease-out group-hover:translate-x-0 group-hover:opacity-100"
          >
            {section.label}
          </span>
        </button>
      ))}
    </nav>
  );
}
