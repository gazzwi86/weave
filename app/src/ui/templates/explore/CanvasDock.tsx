"use client";

import type { JSX, ReactNode } from "react";

import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import type { IconName } from "@ui/atoms/Icon";
import { Pill } from "@ui/atoms/Pill";
import { Toggle } from "@ui/atoms/Toggle";

import type { ExploreVersion } from "./types";

/**
 * CanvasDock — the mock's top-left control stack: the Layers/Overlays/Versions
 * tabs and the single open panel (panels are a stack, so asides can never
 * overlap). Kept deliberately thin — the deep versions/overlay experiences
 * live on their own screens.
 *
 * The New-entity split button that used to live here moved to Topbar.tsx in
 * the header refit (impl-sync 2026-07-31: Topbar, src/ui/organisms/topbar/Topbar.tsx)
 * — it is now a chrome-level control, reachable from every screen, not just Explore.
 */
export type DockPanelId = "layers" | "overlays" | "versions";

export interface CanvasDockProps {
  openPanel: DockPanelId | null;
  onTogglePanel: (panel: DockPanelId) => void;
  /** Layers panel — governance layer count derives from the node list. */
  govOn: boolean;
  govCount: number;
  onToggleGov: (on: boolean) => void;
  /** Layers panel — provenance has its own screen now (see below), not a toggle. */
  onOpenActivityHistory?: () => void;
  /** Overlays panel. */
  impactOn: boolean;
  onToggleImpact: (on: boolean) => void;
  /** Versions panel. */
  versions: readonly ExploreVersion[];
  onOpenVersions?: () => void;
}

const TABS: readonly { id: DockPanelId; label: string; icon: IconName }[] = [
  { id: "layers", label: "Layers", icon: "folder" },
  { id: "overlays", label: "Overlays", icon: "target" },
  { id: "versions", label: "Versions", icon: "git" },
];

function DockRow({
  label,
  children,
}: Readonly<{ label: ReactNode; children: ReactNode }>): JSX.Element {
  return (
    <div className="flex items-center justify-between gap-2 py-[5px] text-md text-text-muted">
      <span className="flex items-center gap-2">{label}</span>
      {children}
    </div>
  );
}

function PanelTitle({ children }: Readonly<{ children: string }>): JSX.Element {
  return (
    <h5 className="m-0 mb-2.5 text-[12px] font-semibold tracking-[.06em] text-text-subtle uppercase">
      {children}
    </h5>
  );
}

/** Navigate-out row — the pattern the Versions panel already used for its own
 *  screen, now shared by Layers/Overlays for the screens their old dead
 *  toggles used to fake (impl-sync 2026-07-31: dead-toggle removal). */
function DockLinkButton({
  onClick,
  children,
}: Readonly<{ onClick: () => void; children: string }>): JSX.Element {
  return (
    <button
      type="button"
      className="mt-2.5 w-full cursor-pointer rounded-md border border-border-strong px-3 py-1.5 text-md font-semibold text-text-muted transition-colors hover:border-accent hover:text-text"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function CanvasDock({
  openPanel,
  onTogglePanel,
  govOn,
  govCount,
  onToggleGov,
  onOpenActivityHistory,
  impactOn,
  onToggleImpact,
  versions,
  onOpenVersions,
}: Readonly<CanvasDockProps>) {
  return (
    <div className="absolute top-4 left-4 z-[24] flex w-[270px] flex-col gap-2">
      <div className="glass flex gap-1 p-1">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={openPanel === tab.id}
            className={cx(
              "flex flex-1 cursor-pointer flex-col items-center gap-[3px] rounded-lg px-1 py-[7px] text-xs font-semibold transition-colors",
              openPanel === tab.id
                ? "bg-accent-soft text-accent"
                : "text-text-muted hover:bg-hover hover:text-text",
            )}
            onClick={() => {
              onTogglePanel(tab.id);
            }}
          >
            <Icon name={tab.icon} size={15} />
            {tab.label}
          </button>
        ))}
      </div>
      {openPanel === "layers" && (
        <div className="glass max-h-[520px] overflow-y-auto p-3.5">
          <PanelTitle>Model layers</PanelTitle>
          <DockRow
            label={
              <>
                Constraints &amp; drivers
                <Pill>{govCount}</Pill>
              </>
            }
          >
            <Toggle
              checked={govOn}
              onChange={onToggleGov}
              aria-label="Constraints & drivers layer"
            />
          </DockRow>
          {onOpenActivityHistory !== undefined && (
            <DockLinkButton onClick={onOpenActivityHistory}>
              Open provenance trails (Activity)
            </DockLinkButton>
          )}
        </div>
      )}
      {openPanel === "overlays" && (
        <div className="glass max-h-[520px] overflow-y-auto p-3.5">
          <PanelTitle>Overlays</PanelTitle>
          <DockRow label="Impact of selection">
            <Toggle
              checked={impactOn}
              onChange={onToggleImpact}
              aria-label="Impact of selection overlay"
            />
          </DockRow>
          {onOpenVersions !== undefined && (
            <DockLinkButton onClick={onOpenVersions}>
              Open version diff (Versions)
            </DockLinkButton>
          )}
        </div>
      )}
      {openPanel === "versions" && (
        <div className="glass max-h-[520px] overflow-y-auto p-3.5">
          <PanelTitle>Model versions</PanelTitle>
          {versions.map((version) => (
            <div
              key={version.id}
              className="flex items-center gap-2 py-[5px] text-md text-text-muted"
            >
              <span
                aria-hidden
                className={cx(
                  "h-2 w-2 rounded-full",
                  version.current ? "bg-accent" : "bg-border-strong",
                )}
              />
              <span className="font-mono text-text">{version.id}</span>
              {version.current && <Pill variant="published">latest</Pill>}
              <span className="ml-auto text-sm text-text-subtle">
                {version.publishedAt} · {version.by}
              </span>
            </div>
          ))}
          {onOpenVersions !== undefined && (
            <DockLinkButton onClick={onOpenVersions}>Open versions page</DockLinkButton>
          )}
        </div>
      )}
    </div>
  );
}
