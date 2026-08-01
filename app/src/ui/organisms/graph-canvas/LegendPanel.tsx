"use client";

import { useState, type JSX, type ReactNode } from "react";

import { Button } from "@ui/atoms/Button";
import { Chip } from "@ui/atoms/Chip";
import { cx } from "@ui/atoms/cx";

import type {
  CanvasEdge,
  CanvasNode,
  ConnectorMeta,
  KindMeta,
  StratumMeta,
} from "./model";
import { ConnectorSample } from "./shapes";

/** Custom-property def as the legend sees it (rides along on the kind meta). */
interface LegendPropertyDef {
  key: string;
  label: string;
  options?: readonly string[];
}
/** KindMeta + optional custom-prop defs — declared locally to keep the organism
 * decoupled from the zod schema (per the model.ts convention). */
type LegendKindMeta = KindMeta & { properties?: readonly LegendPropertyDef[] };

/**
 * LegendPanel — the mock's merged legend + filter controller (Bloom pattern):
 * stratum-grouped kind rows and connector rows with live counts, click-to-
 * toggle grey-out, hover "only" isolate, reset, a custom property-filter form
 * and the inferred-links toggle. Counts are derived from the same node/edge
 * arrays the canvas renders.
 */
export interface PropertyFilter {
  property: string;
  value: string;
}

export interface LegendPanelProps {
  strata: Readonly<Record<string, StratumMeta>>;
  kinds: Readonly<Record<string, LegendKindMeta>>;
  connectors: Readonly<Record<string, ConnectorMeta>>;
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
  hiddenKinds: readonly string[];
  hiddenConnectors: readonly string[];
  onToggleKind: (id: string) => void;
  onToggleConnector: (id: string) => void;
  onIsolateKind: (id: string) => void;
  onIsolateConnector: (id: string) => void;
  /** Row renders only when the reasoner produced a flagged edge set. */
  inferredCount?: number;
  showInferred?: boolean;
  onToggleInferred?: () => void;
  /** Toggled tags — nodes carrying none of them grey out (match ANY). */
  activeTags: readonly string[];
  onToggleTag: (tag: string) => void;
  propertyFilters: readonly PropertyFilter[];
  onAddPropertyFilter: (filter: PropertyFilter) => void;
  onRemovePropertyFilter: (index: number) => void;
  /** True when any filter is active — shows the reset affordance. */
  resetVisible: boolean;
  onReset: () => void;
  /** Footer meta, e.g. "17 types · published v14". */
  meta: string;
  className?: string;
}

/** Kind swatch shaped like the mock's legend (`swStyle`). */
function swatchShapeClass(shape: string): string {
  if (shape === "circle" || shape === "ring") return "rounded-full";
  if (shape === "diamond") return "rounded-[2px] rotate-45";
  return "rounded-[3px]";
}

function KindSwatch({ kind }: Readonly<{ kind: KindMeta }>): JSX.Element {
  const rounded = swatchShapeClass(kind.shape);
  return (
    <span
      aria-hidden
      className={cx("h-[9px] w-[9px] shrink-0", rounded)}
      style={{ background: kind.color }}
    />
  );
}

function LegendRow({
  off,
  onToggle,
  onIsolate,
  sample,
  name,
  nameClassName,
  count,
  title,
}: Readonly<{
  off: boolean;
  onToggle: () => void;
  onIsolate?: () => void;
  sample: ReactNode;
  name: string;
  nameClassName?: string;
  count: string;
  title?: string;
}>): JSX.Element {
  return (
    <div
      className={cx(
        "group flex w-full items-center gap-[7px] rounded-md px-1.5 py-[3px] transition-[background,opacity] duration-150 hover:bg-hover",
        off && "opacity-35",
      )}
    >
      <button
        type="button"
        title={title ?? "Toggle — matching items grey out"}
        aria-pressed={!off}
        onClick={onToggle}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-[7px] text-left text-sm text-text-muted group-hover:text-text"
      >
        {sample}
        <span className={cx("min-w-0 flex-1 truncate", nameClassName)}>{name}</span>
      </button>
      {onIsolate !== undefined && (
        <button
          type="button"
          onClick={onIsolate}
          className="shrink-0 cursor-pointer text-2xs text-accent opacity-0 transition-opacity duration-150 group-hover:opacity-100"
        >
          only
        </button>
      )}
      <span className="shrink-0 font-mono text-xs text-text-subtle">{count}</span>
    </div>
  );
}

function PropertyFilterForm({
  filters,
  onAdd,
  onRemove,
  propertyKeys,
  optionsByKey,
}: Readonly<{
  filters: readonly PropertyFilter[];
  onAdd: (filter: PropertyFilter) => void;
  onRemove: (index: number) => void;
  /** Keys of every custom property defined across the types. */
  propertyKeys: readonly string[];
  /** Enum value suggestions keyed by property key. */
  optionsByKey: ReadonlyMap<string, readonly string[]>;
}>): JSX.Element {
  const [property, setProperty] = useState("");
  const [value, setValue] = useState("");
  const add = () => {
    if (property.trim() === "" || value.trim() === "") return;
    onAdd({ property: property.trim(), value: value.trim() });
    setProperty("");
    setValue("");
  };
  const inputClass =
    "h-7 w-0 min-w-0 flex-1 rounded-md border border-border bg-surface px-2 text-sm text-text placeholder:text-text-subtle focus:border-accent focus:outline-none";
  const valueOptions = optionsByKey.get(property.trim()) ?? [];
  return (
    <details>
      <summary className="cursor-pointer list-none py-0.5 pb-1.5 text-xs font-semibold tracking-[.05em] text-text-subtle uppercase [&::-webkit-details-marker]:hidden">
        Custom filter
      </summary>
      <div className="flex items-center gap-1.5">
        <input
          aria-label="Property"
          placeholder="property"
          list="legend-property-keys"
          value={property}
          className={inputClass}
          onChange={(event) => {
            setProperty(event.target.value);
          }}
        />
        {/* ponytail: fixed datalist ids — fine for one legend; useId() prefix if two ever mount together. */}
        <datalist id="legend-property-keys">
          {propertyKeys.map((key) => (
            <option key={key} value={key} />
          ))}
        </datalist>
        <input
          aria-label="Value"
          placeholder="value"
          list="legend-property-values"
          value={value}
          className={inputClass}
          onChange={(event) => {
            setValue(event.target.value);
          }}
        />
        <datalist id="legend-property-values">
          {valueOptions.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
        <Button variant="ghost" size="sm" onClick={add}>
          Add
        </Button>
      </div>
      {filters.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {filters.map((filter, index) => (
            <Chip
              key={`${filter.property}-${filter.value}`}
              label={`${filter.property} = ${filter.value}`}
              onRemove={() => {
                onRemove(index);
              }}
            />
          ))}
        </div>
      )}
    </details>
  );
}

export function LegendPanel({
  strata,
  kinds,
  connectors,
  nodes,
  edges,
  hiddenKinds,
  hiddenConnectors,
  onToggleKind,
  onToggleConnector,
  onIsolateKind,
  onIsolateConnector,
  inferredCount,
  showInferred = false,
  onToggleInferred,
  activeTags,
  onToggleTag,
  propertyFilters,
  onAddPropertyFilter,
  onRemovePropertyFilter,
  resetVisible,
  onReset,
  meta,
  className,
}: Readonly<LegendPanelProps>) {
  const [folded, setFolded] = useState(false);
  // Live counts — derived from the same arrays the canvas draws (binding rule).
  const kindMap = new Map(Object.entries(kinds));
  const kindCount = (id: string): number => nodes.filter((n) => n.kind === id).length;
  const stratumCount = (id: string): number =>
    nodes.filter((n) => kindMap.get(n.kind)?.stratum === id).length;
  const connCount = (id: string): number =>
    edges.filter((e) => e.connector === id).length;
  const hiddenKindSet = new Set(hiddenKinds);
  const hiddenConnSet = new Set(hiddenConnectors);
  // Tags in use, with live counts off the same node array the canvas draws.
  const allTags = [...new Set(nodes.flatMap((n) => n.tags ?? []))].sort((a, b) =>
    a.localeCompare(b),
  );
  const tagCount = (tag: string): number =>
    nodes.filter((n) => n.tags?.includes(tag) ?? false).length;
  // Custom-property keys defined across the types — feed the filter suggestions.
  const propertyDefs = Object.values(kinds).flatMap((k) => k.properties ?? []);
  const propertyKeys = [...new Set(propertyDefs.map((d) => d.key))];
  const optionsByKey = new Map<string, readonly string[]>(
    propertyDefs.flatMap((d) => (d.options === undefined ? [] : [[d.key, d.options]])),
  );

  return (
    <div className={cx("glass flex max-h-[56vh] w-[252px] flex-col", className)}>
      <div
        className={cx(
          "flex flex-none items-center gap-2 px-3.5 pt-2.5 pb-2",
          !folded && "border-b border-border-soft",
        )}
      >
        <button
          type="button"
          className="flex-1 cursor-pointer text-left text-sm font-semibold tracking-[.06em] text-text-subtle uppercase"
          onClick={() => {
            setFolded((f) => !f);
          }}
        >
          Legend &amp; filters
        </button>
        {resetVisible && (
          <button
            type="button"
            className="cursor-pointer text-sm text-accent"
            onClick={onReset}
          >
            reset
          </button>
        )}
        <button
          type="button"
          aria-label={folded ? "Expand legend" : "Collapse legend"}
          className="flex h-[22px] w-[22px] cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors hover:bg-hover hover:text-text"
          onClick={() => {
            setFolded((f) => !f);
          }}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={cx("transition-transform duration-200", folded && "rotate-180")}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </div>
      {!folded && (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pt-1.5 pb-2.5">
            {Object.entries(strata).map(([stratumId, stratum]) => (
              <div key={stratumId}>
                <div
                  className="flex items-center gap-1.5 px-1.5 pt-2 pb-[3px] text-2xs font-bold tracking-[.08em] uppercase"
                  style={{ color: stratum.color }}
                  title={stratum.description}
                >
                  {stratum.label}
                  <span className="font-medium text-text-subtle">
                    {stratumCount(stratumId)}
                  </span>
                </div>
                {Object.entries(kinds)
                  .filter(([, kind]) => kind.stratum === stratumId)
                  .map(([kindId, kind]) => (
                    <LegendRow
                      key={kindId}
                      off={hiddenKindSet.has(kindId)}
                      onToggle={() => {
                        onToggleKind(kindId);
                      }}
                      onIsolate={() => {
                        onIsolateKind(kindId);
                      }}
                      sample={<KindSwatch kind={kind} />}
                      name={kind.label}
                      count={String(kindCount(kindId))}
                      title="Toggle — matching nodes grey out"
                    />
                  ))}
              </div>
            ))}
            <div
              className="flex items-center gap-1.5 px-1.5 pt-2 pb-[3px] text-2xs font-bold tracking-[.08em] text-text-muted uppercase"
              title="How entities relate — each line style is a different relationship type."
            >
              Connectors
              <span className="font-medium text-text-subtle">{edges.length}</span>
            </div>
            {Object.entries(connectors).map(([connId, connector]) => (
              <LegendRow
                key={connId}
                off={hiddenConnSet.has(connId)}
                onToggle={() => {
                  onToggleConnector(connId);
                }}
                onIsolate={() => {
                  onIsolateConnector(connId);
                }}
                sample={<ConnectorSample connector={connector} />}
                name={connector.label}
                count={String(connCount(connId))}
                title="Toggle — matching edges grey out"
              />
            ))}
            {allTags.length > 0 && (
              <>
                <div
                  className="flex items-center gap-1.5 px-1.5 pt-2 pb-[3px] text-2xs font-bold tracking-[.08em] text-text-muted uppercase"
                  title="Free-form labels on entities — toggle one and everything not carrying it greys out."
                >
                  Tags
                  <span className="font-medium text-text-subtle">{allTags.length}</span>
                </div>
                {allTags.map((tag) => (
                  <LegendRow
                    key={tag}
                    // Inverse of the kind rows: nothing toggled = no filter, so
                    // a row reads "off" only once other tags are selected.
                    off={activeTags.length > 0 && !activeTags.includes(tag)}
                    onToggle={() => {
                      onToggleTag(tag);
                    }}
                    sample={
                      <span
                        aria-hidden
                        className={cx(
                          "h-[9px] w-[9px] shrink-0 rounded-full border",
                          activeTags.includes(tag)
                            ? "border-accent bg-accent"
                            : "border-text-subtle",
                        )}
                      />
                    }
                    name={tag}
                    count={String(tagCount(tag))}
                    title="Toggle — nodes without this tag grey out (any selected tag matches)"
                  />
                ))}
              </>
            )}
            {inferredCount !== undefined && onToggleInferred !== undefined && (
              <LegendRow
                off={!showInferred}
                onToggle={onToggleInferred}
                sample={
                  <svg
                    className="shrink-0"
                    width="26"
                    height="9"
                    viewBox="0 0 26 9"
                    aria-hidden
                  >
                    <line
                      x1="1"
                      y1="4"
                      x2="25"
                      y2="4"
                      stroke="var(--color-accent)"
                      strokeWidth="1.6"
                      strokeDasharray="3 4"
                    />
                  </svg>
                }
                name="Inferred links"
                nameClassName="text-accent"
                count={String(inferredCount)}
                title="Toggle — dashed edges the reasoner worked out (not asserted)"
              />
            )}
          </div>
          <div className="flex-none border-t border-border-soft px-3.5 pt-2 pb-2.5">
            <PropertyFilterForm
              filters={propertyFilters}
              onAdd={onAddPropertyFilter}
              onRemove={onRemovePropertyFilter}
              propertyKeys={propertyKeys}
              optionsByKey={optionsByKey}
            />
            <div className="mt-1.5 flex items-center justify-between text-sm text-text-subtle">
              <span>{meta}</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
