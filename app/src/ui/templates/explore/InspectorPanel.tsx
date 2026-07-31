"use client";

import { useId, type JSX } from "react";

import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";

import { customPropertyRows } from "./customProps";
import type { ExploreKindMeta, ExploreNode, WikiRef } from "./types";

/**
 * InspectorPanel — the mock's `.exp-inspector`: floating glass card for the
 * selected entity with its properties, glossary definition (or the dashed
 * "draft one" affordance), the wiki-page row, and typed relationships with
 * click-through + "Add relationship" prefill.
 */
export interface InspectorRelation {
  direction: "out" | "in";
  connectorLabel: string;
  otherId: string;
  otherName: string;
  /** Why this relationship holds — carried on the edge, shown under the row. */
  rationale?: string;
}

/** One expandable link type on this node — the Search Around row. */
export interface InspectorLinkType {
  connector: string;
  label: string;
  /** Neighbours reachable from this node through this connector. */
  count: number;
}

export interface InspectorPanelProps {
  node: ExploreNode;
  kind: ExploreKindMeta;
  stratumLabel: string;
  relations: readonly InspectorRelation[];
  /** Link types on this node, for per-type expansion (.SPEC.md §5's pivot gesture). */
  linkTypes: readonly InspectorLinkType[];
  /** What the current expansion is showing, e.g. "7 lit · Serving, Manages". */
  searchAroundSummary?: string;
  onSearchAround: (connector: string) => void;
  onClearSearchAround: () => void;
  termTip?: string;
  wikiPage?: WikiRef;
  /** Existing glossary term names — offered as the "link existing term" picker
   * when this node has no term yet. */
  existingTermNames?: readonly string[];
  onLinkTerm?: (termName: string) => void;
  onClose: () => void;
  onSelectOther: (id: string) => void;
  /** Reason `stage` is unavailable — "+ Add relationship" stays visible but
   *  `aria-disabled`, same convention as every other gated control (Entities,
   *  Import, Types); only the Topbar/palette New menu hides instead. */
  addRelationshipGate?: string;
  onAddRelationship: () => void;
  onDraftTerm: () => void;
  onOpenWikiPage?: (pageId: string) => void;
}

/**
 * "Search Around" — .SPEC.md §5 calls per-link-type expansion "the core pivot
 * gesture" of the canvas. Expansion is CUMULATIVE and additive: each click adds
 * the focus node's neighbours through one connector to the lit set, so selecting
 * a newly lit node and expanding again walks the graph outwards a hop at a time.
 *
 * Plain buttons rather than `aria-pressed` toggles on purpose — the lit set spans
 * every node expanded so far, so an individual type has no honest "off" state to
 * toggle back to. Clearing is one explicit control instead.
 */
function SearchAround({
  linkTypes,
  summary,
  onSearchAround,
  onClearSearchAround,
}: Readonly<{
  linkTypes: readonly InspectorLinkType[];
  summary?: string;
  onSearchAround: (connector: string) => void;
  onClearSearchAround: () => void;
}>): JSX.Element | null {
  if (linkTypes.length === 0) return null;
  return (
    <>
      <SectionLabel>Search around</SectionLabel>
      <p className="m-0 mb-1.5 text-xs leading-snug text-text-subtle">
        Light up this entity&rsquo;s neighbours one link type at a time, then expand again
        from whatever you land on.
      </p>
      <div
        role="group"
        aria-label="Expand neighbours by link type"
        className="flex flex-wrap gap-1.5"
      >
        {linkTypes.map((type) => (
          <button
            key={type.connector}
            type="button"
            title={`Light up the ${type.label} neighbours of this entity`}
            onClick={() => {
              onSearchAround(type.connector);
            }}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-hover px-2 py-[3px] text-[13px] text-text hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
          >
            {type.label}
            <span className="font-mono text-[11px] text-text-subtle">{type.count}</span>
          </button>
        ))}
      </div>
      {summary !== undefined && (
        <div className="mt-1.5 flex items-center gap-2">
          <span role="status" className="min-w-0 flex-1 truncate text-xs text-accent">
            {summary}
          </span>
          <Button variant="ghost" size="sm" onClick={onClearSearchAround}>
            Clear
          </Button>
        </div>
      )}
    </>
  );
}

function SectionLabel({ children }: Readonly<{ children: string }>): JSX.Element {
  return (
    <div className="mt-3.5 mb-1.5 text-xs font-semibold tracking-[.06em] text-text-subtle uppercase">
      {children}
    </div>
  );
}

export function InspectorPanel({
  node,
  kind,
  stratumLabel,
  relations,
  linkTypes,
  searchAroundSummary,
  onSearchAround,
  onClearSearchAround,
  termTip,
  wikiPage,
  existingTermNames = [],
  onLinkTerm,
  onClose,
  onSelectOther,
  addRelationshipGate,
  onAddRelationship,
  onDraftTerm,
  onOpenWikiPage,
}: Readonly<InspectorPanelProps>) {
  const addRelationshipNoteId = useId();
  const properties: readonly [string, string][] = [
    ["IRI", node.iri],
    ["Status", node.status],
    ["Steward", node.updatedBy],
    ["Domain", node.domain],
    ["Updated", node.updated],
    ...customPropertyRows(kind.properties, node.values),
  ];
  return (
    <aside
      aria-label={`${node.name} inspector`}
      className="glass absolute top-4 right-4 z-30 flex max-h-[calc(100%-32px)] w-[290px] flex-col overflow-y-auto p-4"
    >
      <div className="flex items-start gap-2.5">
        <span
          aria-hidden
          className="h-[30px] w-[30px] flex-none rounded-[9px]"
          style={{ background: kind.color }}
        />
        <div className="min-w-0 flex-1">
          <h4 className="m-0 text-lg font-semibold tracking-[-.01em]">{node.name}</h4>
          <div
            className="mt-px text-xs font-semibold tracking-[.07em] uppercase"
            style={{ color: kind.color }}
          >
            {kind.label} · {stratumLabel}
          </div>
        </div>
        <IconButton aria-label="Close inspector" size="sm" onClick={onClose}>
          <Icon name="x" size={14} />
        </IconButton>
      </div>
      <SectionLabel>Properties</SectionLabel>
      {properties.map(([key, value]) => (
        <div
          key={key}
          className="flex justify-between gap-2.5 border-b border-border-soft py-[5px] text-[13px]"
        >
          <span className="text-text-muted">{key}</span>
          <span className="truncate text-right font-mono text-xs text-text">{value}</span>
        </div>
      ))}
      {termTip !== undefined ? (
        <div className="mt-2 border-l-2 border-accent pl-[9px] text-sm leading-normal whitespace-pre-line text-text-muted">
          {termTip}
        </div>
      ) : (
        <>
          <Button
            variant="ghost"
            size="md"
            className="mt-2 w-full justify-center border-dashed text-text-subtle"
            onClick={onDraftTerm}
          >
            No term yet — draft one with AI
          </Button>
          {existingTermNames.length > 0 && (
            <details className="mt-1.5">
              <summary className="cursor-pointer text-xs text-text-subtle hover:text-accent">
                …or link an existing term
              </summary>
              <div className="mt-1.5 max-h-[140px] overflow-y-auto rounded-md border border-border-soft p-1.5">
                {existingTermNames.map((name) => (
                  <button
                    key={name}
                    type="button"
                    className="block w-full cursor-pointer truncate rounded-sm px-1.5 py-1 text-left text-[13px] text-text hover:bg-hover"
                    onClick={() => onLinkTerm?.(name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </details>
          )}
        </>
      )}
      {wikiPage !== undefined && (
        <div className="mt-2 flex items-center gap-[7px] text-sm">
          <span aria-hidden className="flex flex-none text-accent">
            <Icon name="scroll" size={12} />
          </span>
          <span className="flex-none text-text-subtle">Wiki page:</span>
          <button
            type="button"
            className={cx(
              "min-w-0 cursor-pointer truncate text-left text-accent",
              onOpenWikiPage === undefined && "cursor-default",
            )}
            onClick={() => onOpenWikiPage?.(wikiPage.id)}
          >
            {wikiPage.title}
          </button>
        </div>
      )}
      <SearchAround
        linkTypes={linkTypes}
        summary={searchAroundSummary}
        onSearchAround={onSearchAround}
        onClearSearchAround={onClearSearchAround}
      />
      <SectionLabel>Relationships</SectionLabel>
      {relations.length === 0 && (
        <div className="py-[5px] text-[13px] text-text-subtle">No relationships yet.</div>
      )}
      {relations.map((rel) => (
        <div
          key={`${rel.connectorLabel}-${rel.otherId}-${rel.direction}`}
          className="border-b border-border-soft/60 py-[5px] last:border-b-0"
        >
          <div className="flex items-center gap-[7px] text-[13px] text-text-muted">
            <span className="font-mono text-[11px] text-accent">
              {rel.direction === "out" ? "→" : "←"} {rel.connectorLabel}{" "}
              {rel.direction === "out" ? "→" : "←"}
            </span>
            <button
              type="button"
              className="cursor-pointer truncate text-text transition-colors hover:text-accent"
              onClick={() => {
                onSelectOther(rel.otherId);
              }}
            >
              {rel.otherName}
            </button>
          </div>
          {rel.rationale !== undefined && (
            <p className="mt-0.5 border-l border-border-soft pl-2 text-xs leading-snug text-text-subtle">
              {rel.rationale}
            </p>
          )}
        </div>
      ))}
      <Button
        variant="ghost"
        size="md"
        className="mt-2 w-full justify-center"
        onClick={onAddRelationship}
        {...gated(addRelationshipGate, addRelationshipNoteId)}
      >
        + Add relationship
      </Button>
      <PermissionNote id={addRelationshipNoteId} reason={addRelationshipGate} />
    </aside>
  );
}
