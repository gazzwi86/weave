"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";

/**
 * AppShell — the mock's `.app-shell` frame: icon rail | collapsible sidebar |
 * main column (topbar + body area). Everything visible arrives via slots so
 * this template imports nothing from the parallel rail/sidebar/topbar agents.
 *
 * Slot-props convention: `rail`, `sidebar` and `topbar` accept either a plain
 * ReactNode or a render function receiving `{ sidebarCollapsed, toggleSidebar }`
 * — the collapse state lives here (lifted), so the topbar can render the
 * expand button and the sidebar can react without prop-drilling by consumers.
 *
 * Responsive: below 1280px the sidebar auto-collapses (and re-expands when the
 * viewport grows past it), matching the mock's narrow-canvas behaviour.
 */
export interface AppShellSlotProps {
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
}

export type AppShellSlot = ReactNode | ((slotProps: AppShellSlotProps) => ReactNode);

export interface AppShellProps {
  rail: AppShellSlot;
  sidebar: AppShellSlot;
  topbar: AppShellSlot;
  /** Body area content (screens/canvases). */
  children: ReactNode;
  /** Fixed right-edge copilot panel/tab — rendered as-is above the shell. */
  copilot?: ReactNode;
  /** Bottom feedback surface — mount the ToastProvider's stack or similar here. */
  toasts?: ReactNode;
  defaultSidebarCollapsed?: boolean;
}

const NARROW_VIEWPORT_QUERY = "(max-width: 1279px)";

/* Media-query store for useSyncExternalStore (SSR snapshot: wide). */
function subscribeNarrow(onChange: () => void) {
  const mq = window.matchMedia(NARROW_VIEWPORT_QUERY);
  mq.addEventListener("change", onChange);
  return () => {
    mq.removeEventListener("change", onChange);
  };
}
const getNarrowSnapshot = () => window.matchMedia(NARROW_VIEWPORT_QUERY).matches;
const getNarrowServerSnapshot = () => false;

export function AppShell({
  rail,
  sidebar,
  topbar,
  children,
  copilot,
  toasts,
  defaultSidebarCollapsed = false,
}: Readonly<AppShellProps>) {
  const isNarrow = useSyncExternalStore(
    subscribeNarrow,
    getNarrowSnapshot,
    getNarrowServerSnapshot,
  );
  // User toggle overrides the responsive default until the breakpoint is
  // crossed again (`whenNarrow` mismatch invalidates it) — so shrinking
  // auto-collapses and growing auto-expands, like the mock.
  const [override, setOverride] = useState<{
    collapsed: boolean;
    whenNarrow: boolean;
  } | null>(null);

  const sidebarCollapsed =
    override !== null && override.whenNarrow === isNarrow
      ? override.collapsed
      : defaultSidebarCollapsed || isNarrow;

  const slotProps: AppShellSlotProps = {
    sidebarCollapsed,
    toggleSidebar: () =>
      setOverride({ collapsed: !sidebarCollapsed, whenNarrow: isNarrow }),
  };

  const renderSlot = (slot: AppShellSlot) =>
    typeof slot === "function" ? slot(slotProps) : slot;

  return (
    <div className="flex h-dvh overflow-hidden bg-bg text-text">
      {renderSlot(rail)}
      <div
        inert={sidebarCollapsed}
        className={`flex-none overflow-hidden transition-[width,opacity] duration-[220ms] ease-(--ease-out) ${
          sidebarCollapsed ? "w-0 opacity-0" : "w-[232px] opacity-100"
        }`}
      >
        {renderSlot(sidebar)}
      </div>
      <div className="relative flex min-w-0 flex-1 flex-col">
        {renderSlot(topbar)}
        <div className="relative min-h-0 flex-1 overflow-hidden">{children}</div>
      </div>
      {copilot}
      {toasts}
    </div>
  );
}
