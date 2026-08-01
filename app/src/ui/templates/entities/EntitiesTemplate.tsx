"use client";

import { useId, useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";
import { Pill } from "@ui/atoms/Pill";
import { SeverityBadge, type Severity } from "@ui/atoms/SeverityBadge";
import { Skeleton } from "@ui/atoms/Skeleton";
import { Tooltip } from "@ui/atoms/Tooltip";
import { DataTable, type DataTableColumn } from "@ui/molecules/data-table/DataTable";
import { TablePagination } from "@ui/molecules/data-table/TablePagination";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { FilterBar, type FilterBarChip } from "@ui/molecules/filter-bar/FilterBar";
import { PencilIcon, TrashIcon } from "@ui/molecules/mutation-card/icons";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";
import { ConfirmModal } from "@ui/organisms/feedback/ConfirmModal";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import type { Gates } from "../permissions";

/**
 * EntitiesTemplate — the mock's `#sub-instances`: faceted entity list
 * (stratum/type chips + search) beside the dynamic inspector aside
 * (properties, typed relationships, glossary terms, wiki-page link row).
 * Pure presentation — rows, facet state and the inspector slice arrive via
 * props from the route container (list from /api/v1/entities, inspector from
 * /api/v1/entities/\{id\}).
 */
/** Re-exported so route containers can type chips without importing molecules. */
export type EntitiesFilterChip = FilterBarChip;

export interface EntityRow {
  id: string;
  name: string;
  iri: string;
  kindLabel: string;
  kindColor: string;
  status: "published" | "draft";
  steward: string;
  updated: string;
  /** This entity's current SHACL fails, tallied by severity — the Rules page's
   * per-shape `fails` counted for one focus node. */
  violations: { violations: number; warnings: number };
}

export interface InspectorViolation {
  severity: Severity;
  path: string;
  message: string;
  sourceShape: string;
}

export interface InspectorRelation {
  key: string;
  direction: "out" | "in";
  connectorLabel: string;
  entityId: string;
  entityName: string;
}

export interface InspectorDetail {
  id: string;
  name: string;
  kindLabel: string;
  kindColor: string;
  stratumLabel: string;
  description?: string;
  properties: readonly { label: string; value: string; mono?: boolean }[];
  relations: readonly InspectorRelation[];
  terms: readonly { term: string; definition: string }[];
  wikiPage: { id: string; title: string } | null;
  /** This entity's SHACL fails — what to fix before hitting Edit. */
  violations: readonly InspectorViolation[];
}

export type EntitiesInspector =
  | { state: "empty" }
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; detail: InspectorDetail };

export interface EntitiesTemplateProps {
  searchValue: string;
  onSearchChange: (value: string) => void;
  /** Stratum chips followed by the active stratum's kind chips. */
  chips: readonly FilterBarChip[];
  onChipToggle: (id: string) => void;
  rows: readonly EntityRow[];
  /** Filtered total across pages — from the API's X-Total-Count. */
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  selectedId: string | null;
  onSelectEntity: (id: string) => void;
  inspector: EntitiesInspector;
  onViewOnCanvas: (id: string) => void;
  onOpenWiki: (pageId: string) => void;
  /**
   * Reasons the signed-in role may not act, per `useGates()`. New/Edit/Delete
   * all cost `stage` — visible, `aria-disabled`, never hidden (contrast the
   * Topbar "New" menu's hide-when-ungranted exception).
   */
  gates?: Gates;
  /** Opens the create drawer (aside) — omit to hide the New button. */
  onNewEntity?: () => void;
  /** Opens the edit drawer for the selected entity — omit to hide Edit. */
  onEditEntity?: (id: string) => void;
  /** Stages an entity retraction — omit to hide the row trash affordance. The
   * template owns the confirm modal and the success/error toast (mirrors
   * `TypesTemplate`'s delete flow), so this resolves/rejects the stage itself. */
  onDeleteEntity?: (id: string) => Promise<void>;
}

/** The auto-attach proposal every type/entity change stages onto — same literal as
 * `useCanvasDrafts.ts`'s `DRAFT_PROPOSAL_NAME`; only used for toast copy here. */
const DRAFT_PROPOSAL_NAME = "Canvas drafts";

/**
 * Both severities can hold at once, so both render — colour is never the only
 * signal (docs/standards/design/color.md, the SeverityBadge tint incident): the
 * word "violation"/"warning" carries the meaning, the danger/warn tint reinforces it.
 */
function ViolationsCell({
  violations,
  warnings,
}: Readonly<{ violations: number; warnings: number }>) {
  if (violations === 0 && warnings === 0) {
    return <span className="text-text-subtle">—</span>;
  }
  return (
    <span className="flex flex-col gap-0.5 text-xs font-medium">
      {violations > 0 && (
        <span className="text-danger">
          {violations} {violations === 1 ? "violation" : "violations"}
        </span>
      )}
      {warnings > 0 && (
        <span className="text-warn">
          {warnings} {warnings === 1 ? "warning" : "warnings"}
        </span>
      )}
    </span>
  );
}

const COLUMNS: readonly DataTableColumn<EntityRow>[] = [
  {
    id: "name",
    header: "Name",
    render: (row) => (
      <>
        <b>{row.name}</b>
        <span className="block font-mono text-xs text-text-subtle">{row.iri}</span>
      </>
    ),
  },
  {
    id: "type",
    header: "Type",
    width: "140px",
    render: (row) => (
      <span className="font-medium" style={{ color: row.kindColor }}>
        {row.kindLabel}
      </span>
    ),
  },
  {
    id: "status",
    header: "Status",
    width: "110px",
    render: (row) => <Pill variant={row.status}>{row.status}</Pill>,
  },
  {
    id: "violations",
    header: "Violations",
    width: "130px",
    render: (row) => <ViolationsCell {...row.violations} />,
  },
  {
    id: "steward",
    header: "Steward",
    width: "140px",
    render: (row) => <span className="text-text-muted">{row.steward}</span>,
  },
  {
    id: "updated",
    header: "Updated",
    width: "100px",
    align: "right",
    render: (row) => <span className="text-text-subtle">{row.updated}</span>,
  },
];

function InsSection({ children }: Readonly<{ children: string }>) {
  return (
    <div className="mt-4 mb-1.5 text-xs font-semibold uppercase tracking-[.06em] text-text-subtle">
      {children}
    </div>
  );
}

function InspectorBody({
  detail,
  onSelectEntity,
  onViewOnCanvas,
  onOpenWiki,
  onEditEntity,
  stageGate,
  stageNoteId,
}: Readonly<{
  detail: InspectorDetail;
  onSelectEntity: (id: string) => void;
  onViewOnCanvas: (id: string) => void;
  onOpenWiki: (pageId: string) => void;
  onEditEntity?: (id: string) => void;
  stageGate?: string;
  stageNoteId: string;
}>) {
  return (
    <>
      <div className="flex items-center gap-2.5">
        <span
          aria-hidden
          className="w-3 h-3 rounded-md shrink-0"
          style={{ background: detail.kindColor }}
        />
        <div className="min-w-0">
          <h4 className="m-0 text-md font-semibold text-text">{detail.name}</h4>
          <div className="text-sm font-medium" style={{ color: detail.kindColor }}>
            {detail.kindLabel} · {detail.stratumLabel}
          </div>
        </div>
      </div>
      {detail.description !== undefined && (
        <p className="m-0 mt-2 text-sm leading-normal text-text-muted">
          {detail.description}
        </p>
      )}
      <InsSection>Properties</InsSection>
      {detail.properties.map((prop) => (
        <div
          key={prop.label}
          className="flex justify-between gap-3 py-1 text-sm border-b border-border-soft last:border-b-0"
        >
          <span className="text-text-subtle shrink-0">{prop.label}</span>
          <span
            className={
              prop.mono === true
                ? "font-mono text-xs text-text-muted text-right break-all"
                : "text-text text-right"
            }
          >
            {prop.value}
          </span>
        </div>
      ))}
      <InsSection>Relationships</InsSection>
      {detail.relations.length === 0 && (
        <p className="m-0 text-sm text-text-subtle">No relationships yet.</p>
      )}
      {detail.relations.map((rel) => (
        <div key={rel.key} className="flex items-center gap-2 py-1 text-sm">
          <span className="font-mono text-xs text-text-subtle shrink-0">
            {rel.direction === "out" ? "→" : "←"} {rel.connectorLabel}{" "}
            {rel.direction === "out" ? "→" : "←"}
          </span>
          <button
            type="button"
            onClick={() => {
              onSelectEntity(rel.entityId);
            }}
            className="text-accent bg-transparent border-0 p-0 cursor-pointer text-sm text-left hover:underline focus-visible:outline-2 focus-visible:outline-accent"
          >
            {rel.entityName}
          </button>
        </div>
      ))}
      {detail.terms.length > 0 && (
        <>
          <InsSection>Glossary</InsSection>
          {detail.terms.map((term) => (
            <p key={term.term} className="m-0 py-0.5 text-sm text-text-muted">
              <b className="text-text">{term.term}</b> — {term.definition}
            </p>
          ))}
        </>
      )}
      {detail.wikiPage !== null && (
        <>
          <InsSection>Wiki</InsSection>
          <button
            type="button"
            onClick={() => {
              if (detail.wikiPage !== null) onOpenWiki(detail.wikiPage.id);
            }}
            className="flex w-full items-center gap-2 rounded-md border border-border bg-raised px-2.5 py-2 text-sm text-text cursor-pointer text-left hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
          >
            <Icon name="book" size={13} />
            <span className="flex-1 truncate">{detail.wikiPage.title}</span>
            <span className="text-text-subtle">→</span>
          </button>
        </>
      )}
      {detail.violations.length > 0 && (
        <>
          <InsSection>Violations</InsSection>
          {detail.violations.map((v, index) => (
            <div
              key={`${v.sourceShape}-${v.path}-${String(index)}`}
              className="flex flex-col gap-1 py-1.5 text-sm border-b border-border-soft last:border-b-0"
            >
              <div className="flex items-center gap-2">
                <SeverityBadge severity={v.severity} />
                <span className="font-mono text-xs text-text-subtle">
                  {v.sourceShape}
                </span>
              </div>
              <p className="m-0 text-text-muted">{v.message}</p>
              <span className="font-mono text-xs text-text-subtle break-all">
                {v.path}
              </span>
            </div>
          ))}
        </>
      )}
      <div className="mt-4 flex gap-2">
        <Button
          variant="gradient"
          size="sm"
          onClick={() => {
            onViewOnCanvas(detail.id);
          }}
        >
          View on canvas
        </Button>
        {onEditEntity !== undefined && (
          <Button
            variant="ghost"
            size="sm"
            {...gated(stageGate, stageNoteId)}
            onClick={() => {
              onEditEntity(detail.id);
            }}
          >
            Edit
          </Button>
        )}
      </div>
      <PermissionNote id={stageNoteId} reason={stageGate} />
    </>
  );
}

function InspectorPane(
  props: Readonly<
    Pick<
      EntitiesTemplateProps,
      "inspector" | "onSelectEntity" | "onViewOnCanvas" | "onOpenWiki" | "onEditEntity"
    > & { stageGate?: string; stageNoteId: string }
  >,
) {
  const { inspector } = props;
  if (inspector.state === "loading") {
    return (
      <div className="flex flex-col gap-2.5" aria-label="Loading entity">
        <Skeleton height={20} width="60%" />
        <Skeleton height={12} />
        <Skeleton height={12} />
        <Skeleton height={12} width="80%" />
      </div>
    );
  }
  if (inspector.state === "error") {
    return <p className="m-0 text-sm leading-relaxed text-danger">{inspector.message}</p>;
  }
  if (inspector.state === "empty") {
    return (
      <p className="m-0 text-sm leading-relaxed text-text-subtle">
        Select a row to inspect it — properties, typed relationships and a jump to the
        canvas.
      </p>
    );
  }
  return (
    <InspectorBody
      detail={inspector.detail}
      onSelectEntity={props.onSelectEntity}
      onViewOnCanvas={props.onViewOnCanvas}
      onOpenWiki={props.onOpenWiki}
      onEditEntity={props.onEditEntity}
      stageGate={props.stageGate}
      stageNoteId={props.stageNoteId}
    />
  );
}

export function EntitiesTemplate({
  searchValue,
  onSearchChange,
  chips,
  onChipToggle,
  rows,
  total,
  page,
  pageSize,
  onPageChange,
  selectedId,
  onSelectEntity,
  inspector,
  onViewOnCanvas,
  onOpenWiki,
  gates = {},
  onNewEntity,
  onEditEntity,
  onDeleteEntity,
}: Readonly<EntitiesTemplateProps>) {
  const { toast } = useToast();
  const [deleting, setDeleting] = useState<EntityRow | null>(null);
  const newEntityNoteId = useId();
  const inspectorStageNoteId = useId();
  const rowStageNoteId = useId();

  const confirmDelete = () => {
    if (deleting === null || onDeleteEntity === undefined) return;
    const target = deleting;
    onDeleteEntity(target.id)
      .then(() => {
        setDeleting(null);
        toast("success", `“${target.name}” staged onto «${DRAFT_PROPOSAL_NAME}».`);
      })
      .catch((err: unknown) => {
        setDeleting(null);
        toast(
          "error",
          err instanceof Error ? err.message : "Could not stage the delete.",
        );
      });
  };

  // Always-visible pencil/trash — the goals convention (GoalCard/GlossaryTemplate),
  // built here rather than in the module-level COLUMNS since it needs the handlers.
  const columns: readonly DataTableColumn<EntityRow>[] =
    onEditEntity === undefined && onDeleteEntity === undefined
      ? COLUMNS
      : [
          ...COLUMNS,
          {
            id: "actions",
            header: "",
            width: "72px",
            render: (row) => (
              <span
                className="flex justify-end gap-1"
                onClick={(event) => {
                  event.stopPropagation();
                }}
              >
                {onEditEntity !== undefined && (
                  <IconButton
                    size="xs"
                    aria-label={`Edit entity ${row.name}`}
                    {...gated(gates.stage, rowStageNoteId)}
                    onClick={() => {
                      onEditEntity(row.id);
                    }}
                  >
                    <PencilIcon size={12} />
                  </IconButton>
                )}
                {onDeleteEntity !== undefined && (
                  <IconButton
                    size="xs"
                    aria-label={`Delete entity ${row.name}`}
                    {...gated(gates.stage, rowStageNoteId)}
                    onClick={() => {
                      setDeleting(row);
                    }}
                  >
                    <TrashIcon size={12} />
                  </IconButton>
                )}
              </span>
            ),
          },
        ];

  return (
    <main className="h-full min-h-0 overflow-y-auto bg-bg">
      <div className="max-w-[1340px] mx-auto px-6 py-6">
        <PageHeader
          eyebrow="Constitution"
          title="Entities"
          tooltip={
            <Tooltip title="Entities">
              An entity is one real thing of a type — “End-of-day reconciliation” is an
              entity of type Process. Each gets a permanent identifier (IRI), so links to
              it never break even if it is renamed.
            </Tooltip>
          }
          sub="Every entity in the model — filter by stratum and type, inspect, and jump to the canvas."
          actions={
            onNewEntity !== undefined && (
              <div className="flex flex-col items-end gap-1.5">
                <Button
                  variant="gradient"
                  size="sm"
                  {...gated(gates.stage, newEntityNoteId)}
                  onClick={onNewEntity}
                >
                  New entity
                </Button>
                <PermissionNote id={newEntityNoteId} reason={gates.stage} />
              </div>
            )
          }
        />
        <FilterBar
          searchValue={searchValue}
          onSearchChange={onSearchChange}
          searchPlaceholder="Search entities…"
          searchLabel="Search entities"
          chips={chips}
          onChipToggle={onChipToggle}
        >
          <span className="text-md text-text-subtle">Status: any</span>
        </FilterBar>
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5 items-start">
          <DataTable
            label="Entities"
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            onRowClick={(row) => {
              onSelectEntity(row.id);
            }}
            selectedKey={selectedId ?? undefined}
            empty={
              <EmptyState title="Nothing matches">
                Clear a facet or the search to see the model’s entities.
              </EmptyState>
            }
            footer={
              <TablePagination
                total={total}
                page={page}
                pageSize={pageSize}
                onPageChange={onPageChange}
              />
            }
          />
          <SideCard title="Inspector" icon="search" className="mb-0">
            <InspectorPane
              inspector={inspector}
              onSelectEntity={onSelectEntity}
              onViewOnCanvas={onViewOnCanvas}
              onOpenWiki={onOpenWiki}
              onEditEntity={onEditEntity}
              stageGate={gates.stage}
              stageNoteId={inspectorStageNoteId}
            />
          </SideCard>
        </div>
        {(onEditEntity !== undefined || onDeleteEntity !== undefined) && (
          <PermissionNote id={rowStageNoteId} reason={gates.stage} />
        )}
      </div>
      <ConfirmModal
        open={deleting !== null}
        title={`Delete “${deleting?.name ?? ""}”?`}
        body="Staged as a retraction on the auto-attach proposal — the entity stays in the model until it's merged."
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onClose={() => {
          setDeleting(null);
        }}
      />
    </main>
  );
}
