"use client";

import { KChip } from "@ui/atoms/KChip";
import type { GatedProps } from "@ui/atoms/PermissionNote";
import { Pill } from "@ui/atoms/Pill";
import { StatusDot } from "@ui/atoms/StatusDot";
import { cx } from "@ui/atoms/cx";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { StatementCard } from "@ui/molecules/statement-card/StatementCard";

import type { Statement } from "@/lib/schemas/governance";

import type { EntityRef, GovDocument } from "./governanceDerive";

/**
 * StatementsPanel — the Governance Statements tab (Q9=C): one StatementCard
 * per governing sentence, filterable by source document and by
 * enforced/recorded status. Statements from a deactivated policy graph dim
 * with an `sh:deactivated` pill.
 */
export type StatusFilter = "all" | "enforced" | "recorded";

export interface StatementsPanelProps {
  documents: readonly GovDocument[];
  statements: readonly Statement[];
  activeGraphs: Readonly<Partial<Record<string, boolean>>>;
  docFilter: string;
  statusFilter: StatusFilter;
  onDocFilter: (doc: string) => void;
  onStatusFilter: (status: StatusFilter) => void;
  onOpenShape: (shapeId: string) => void;
  onCompile: (statement: Statement) => void;
  /** Node id → name/hue, for the modelledAs / dictates entity chips. */
  entities?: Readonly<Partial<Record<string, EntityRef>>>;
  /** Open an entity on the Explore canvas. */
  onOpenEntity?: (id: string) => void;
  onEditStatement?: (statement: Statement) => void;
  onDeleteStatement?: (statement: Statement) => void;
  /** Gate attributes for the per-card Edit/Delete actions. */
  editGate?: GatedProps;
}

/** Mono accent connector label (the mock's `.conn-chip`) — e.g. "dictates". */
function ConnChip({ label }: Readonly<{ label: string }>) {
  return (
    <span className="inline-flex items-center rounded-[5px] bg-accent-soft px-[7px] py-[2px] font-mono text-xs text-accent">
      {label}
    </span>
  );
}

/** Clickable `.echip` with a kind-colored dot — jumps to the entity on the canvas. */
function EntityLinkChip({
  id,
  entities,
  prefix,
  onOpen,
}: Readonly<{
  id: string;
  entities: Readonly<Partial<Record<string, EntityRef>>>;
  prefix?: string;
  onOpen?: (id: string) => void;
}>) {
  const ref = entities[id];
  const label = ref?.label ?? id;
  return (
    <button
      type="button"
      title="Open in Explore"
      onClick={() => onOpen?.(id)}
      className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-hover px-2 py-[3px] text-sm text-text hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
    >
      <StatusDot color={ref?.color ?? "var(--color-text-subtle)"} size={7} />
      {prefix === undefined ? label : `${prefix}${label}`}
    </button>
  );
}

/** "Modelled as: X" + "dictates → …" footer chips (mock's Enterprise Cloud rows). */
function statementChips(
  statement: Statement,
  entities: Readonly<Partial<Record<string, EntityRef>>>,
  onOpen?: (id: string) => void,
) {
  const modelled = statement.modelledAs;
  const dictates = statement.dictates ?? [];
  if (modelled === undefined && dictates.length === 0) return undefined;
  return (
    <>
      {modelled !== undefined && (
        <EntityLinkChip
          id={modelled}
          entities={entities}
          prefix="Modelled as: "
          onOpen={onOpen}
        />
      )}
      {dictates.length > 0 && <ConnChip label="dictates" />}
      {dictates.map((id) => (
        <EntityLinkChip key={id} id={id} entities={entities} onOpen={onOpen} />
      ))}
    </>
  );
}

export function filterStatements(
  statements: readonly Statement[],
  docFilter: string,
  statusFilter: StatusFilter,
): Statement[] {
  return statements.filter(
    (s) =>
      (docFilter === "all" || s.document === docFilter) &&
      (statusFilter === "all" || (statusFilter === "enforced") === (s.shape !== null)),
  );
}

export function StatementsPanel({
  documents,
  statements,
  activeGraphs,
  docFilter,
  statusFilter,
  onDocFilter,
  onStatusFilter,
  onOpenShape,
  onCompile,
  entities = {},
  onOpenEntity,
  onEditStatement,
  onDeleteStatement,
  editGate,
}: Readonly<StatementsPanelProps>) {
  const items = filterStatements(statements, docFilter, statusFilter);
  return (
    <div>
      <p className="m-0 mb-3 text-sm leading-relaxed text-text-muted">
        One card per governing sentence, quoted verbatim with its source (
        <span className="font-mono text-xs">dcterms:source</span> ·{" "}
        <span className="font-mono text-xs">prov:wasQuotedFrom</span>). MUST / SHOULD /
        MAY maps to Violation / Warning / Info.
      </p>
      <div className="mb-3.5 flex flex-wrap items-center gap-1.5">
        <KChip
          label="All documents"
          active={docFilter === "all"}
          onClick={() => {
            onDocFilter("all");
          }}
        />
        {documents.map((doc) => (
          <KChip
            key={doc.name}
            label={doc.category}
            title={doc.name}
            active={docFilter === doc.name}
            onClick={() => {
              onDocFilter(doc.name);
            }}
          />
        ))}
        <span aria-hidden className="mx-1 w-px self-stretch bg-border-strong" />
        {(
          [
            ["all", "Any status"],
            ["enforced", "Enforced"],
            ["recorded", "Recorded only"],
          ] as const
        ).map(([value, label]) => (
          <KChip
            key={value}
            label={label}
            active={statusFilter === value}
            onClick={() => {
              onStatusFilter(value);
            }}
          />
        ))}
      </div>
      {items.length === 0 ? (
        <EmptyState icon="shield" title="No statements match this filter">
          Clear a chip above — every governing sentence lives here, enforced or not.
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-2.5">
          {items.map((statement) => {
            const active = activeGraphs[statement.document] ?? true;
            const shape = statement.shape;
            return (
              <div key={statement.name} className={cx(!active && "opacity-45")}>
                {!active && (
                  <Pill
                    className="mb-1"
                    title="This document's named graph is switched off"
                  >
                    sh:deactivated
                  </Pill>
                )}
                <StatementCard
                  name={statement.name}
                  quote={statement.quote}
                  document={statement.document}
                  section={statement.section}
                  rfc={statement.rfc}
                  enforcedBy={shape ?? undefined}
                  onOpenShape={
                    shape === null
                      ? undefined
                      : () => {
                          onOpenShape(shape);
                        }
                  }
                  onCompile={
                    shape === null
                      ? () => {
                          onCompile(statement);
                        }
                      : undefined
                  }
                  chips={statementChips(statement, entities, onOpenEntity)}
                  onEdit={
                    onEditStatement &&
                    (() => {
                      onEditStatement(statement);
                    })
                  }
                  onDelete={
                    onDeleteStatement &&
                    (() => {
                      onDeleteStatement(statement);
                    })
                  }
                  editGate={editGate}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
