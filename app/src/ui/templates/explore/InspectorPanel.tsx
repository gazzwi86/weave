"use client";

import type { JSX } from "react";

import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";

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

export interface InspectorPanelProps {
  node: ExploreNode;
  kind: ExploreKindMeta;
  stratumLabel: string;
  relations: readonly InspectorRelation[];
  termTip?: string;
  wikiPage?: WikiRef;
  onClose: () => void;
  onSelectOther: (id: string) => void;
  onAddRelationship: () => void;
  onDraftTerm: () => void;
  onOpenWikiPage?: (pageId: string) => void;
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
  termTip,
  wikiPage,
  onClose,
  onSelectOther,
  onAddRelationship,
  onDraftTerm,
  onOpenWikiPage,
}: Readonly<InspectorPanelProps>) {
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
        <Button
          variant="ghost"
          size="md"
          className="mt-2 w-full justify-center border-dashed text-text-subtle"
          onClick={onDraftTerm}
        >
          No term yet — draft one with AI
        </Button>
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
      >
        + Add relationship
      </Button>
    </aside>
  );
}
