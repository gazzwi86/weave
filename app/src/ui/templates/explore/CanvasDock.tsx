"use client";

import type { JSX, ReactNode } from "react";

import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import type { IconName } from "@ui/atoms/Icon";
import { Pill } from "@ui/atoms/Pill";
import { Toggle } from "@ui/atoms/Toggle";

import type { ExploreVersion } from "./types";

/**
 * CanvasDock — the mock's top-left control stack: the New-entity split button
 * (+ caret menu), the Layers/Overlays/Versions tabs and the single open panel
 * (panels are a stack, so asides can never overlap). Kept deliberately thin —
 * the deep versions/overlay experiences live on their own screens.
 */
export type DockPanelId = "layers" | "overlays" | "versions";

export interface CanvasDockProps {
  openPanel: DockPanelId | null;
  onTogglePanel: (panel: DockPanelId) => void;
  newMenuOpen: boolean;
  onToggleNewMenu: () => void;
  onNewEntity: () => void;
  onNewRelationship: () => void;
  /** Layers panel — governance layer count derives from the node list. */
  govOn: boolean;
  govCount: number;
  onToggleGov: (on: boolean) => void;
  onProvenanceInfo: () => void;
  /** Overlays panel. */
  impactOn: boolean;
  onToggleImpact: (on: boolean) => void;
  onDiffInfo: () => void;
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

export function CanvasDock({
  openPanel,
  onTogglePanel,
  newMenuOpen,
  onToggleNewMenu,
  onNewEntity,
  onNewRelationship,
  govOn,
  govCount,
  onToggleGov,
  onProvenanceInfo,
  impactOn,
  onToggleImpact,
  onDiffInfo,
  versions,
  onOpenVersions,
}: Readonly<CanvasDockProps>) {
  return (
    <div className="absolute top-4 left-4 z-[24] flex w-[270px] flex-col gap-2">
      <div className="glass flex p-[3px]">
        <div className="flex h-[30px] flex-1">
          <button
            type="button"
            className="bg-accent-gradient flex h-full flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-l-[9px] text-md font-semibold text-on-accent transition-[filter] hover:brightness-110"
            onClick={onNewEntity}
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
            aria-expanded={newMenuOpen}
            className="bg-accent-gradient ml-px flex h-full w-7 cursor-pointer items-center justify-center rounded-r-[9px] text-on-accent transition-[filter] hover:brightness-110"
            onClick={onToggleNewMenu}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        </div>
      </div>
      {newMenuOpen && (
        <div className="glass absolute top-[42px] left-0 z-[26] w-[250px] py-1.5">
          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-2 px-3.5 py-[7px] text-left text-md text-text-muted transition-colors hover:bg-hover hover:text-text"
            onClick={onNewEntity}
          >
            <Icon name="graph" size={13} />
            New entity
          </button>
          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-2 px-3.5 py-[7px] text-left text-md text-text-muted transition-colors hover:bg-hover hover:text-text"
            onClick={onNewRelationship}
          >
            <Icon name="git" size={13} />
            New relationship
          </button>
        </div>
      )}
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
          <DockRow label="Provenance trails">
            <Toggle
              checked={false}
              onChange={onProvenanceInfo}
              aria-label="Provenance trails layer"
            />
          </DockRow>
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
          <DockRow label="Version diff">
            <Toggle
              checked={false}
              onChange={onDiffInfo}
              aria-label="Version diff overlay"
            />
          </DockRow>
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
            <button
              type="button"
              className="mt-2.5 w-full cursor-pointer rounded-md border border-border-strong px-3 py-1.5 text-md font-semibold text-text-muted transition-colors hover:border-accent hover:text-text"
              onClick={onOpenVersions}
            >
              Open versions page
            </button>
          )}
        </div>
      )}
    </div>
  );
}
