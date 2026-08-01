"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { IconButton } from "@ui/atoms/IconButton";
import { PermissionNote, gated } from "@ui/atoms/PermissionNote";
import { Pill } from "@ui/atoms/Pill";
import { Tooltip } from "@ui/atoms/Tooltip";
import { DataTable, type DataTableColumn } from "@ui/molecules/data-table/DataTable";
import { TablePagination } from "@ui/molecules/data-table/TablePagination";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { FilterBar, type FilterBarChip } from "@ui/molecules/filter-bar/FilterBar";
import { PencilIcon, TrashIcon } from "@ui/molecules/mutation-card/icons";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { ConfirmModal } from "@ui/organisms/feedback/ConfirmModal";
import { useToast } from "@ui/organisms/feedback/ToastProvider";
import { useOpenOnToken } from "@ui/templates/workspace-shell/useOpenOnToken";

import type { Gates } from "../permissions";
import { TypeFormDrawer, type TypeDraft } from "./TypeFormDrawer";

/** decision 7B's delete-modal resolution — mirrors `DeleteTypeResolution`
 * (src/lib/schemas/types.ts) without importing a server schema into the UI layer. */
export type TypeDeleteResolution =
  { entities: "delete" } | { entities: "reassign"; reassignTo: string };

/** Literal id — this template renders once per page, so it cannot collide. */
const TYPES_NOTE = "gate-types-write";

/** The auto-attach proposal every type/entity change stages onto — same literal as
 * `useCanvasDrafts.ts`'s `DRAFT_PROPOSAL_NAME` and the server's
 * `AUTO_ATTACH_PROPOSAL_NAME` (store/proposals.ts); only used for toast copy here. */
const DRAFT_PROPOSAL_NAME = "Canvas drafts";

/**
 * TypesTemplate — the mock's `#sub-types`: the built-in type table (origin
 * Built-in/Custom pills + "?" column tooltip, wave-7 decisions) and the
 * connector-types table with notation samples. Pure presentation — rows,
 * counts and facet state arrive via props, derived by the route container
 * from the explore-graph BFF slice.
 */
/** Re-exported so route containers can type chips without importing molecules. */
export type TypesFilterChip = FilterBarChip;

export interface TypeRow {
  id: string;
  label: string;
  /** Kind hue from the graph meta (hex). */
  color: string;
  stratumLabel: string;
  stratumColor: string;
  description: string;
  /** The 3D solid signing the type on the canvas — edit mode's prefill. */
  solid: string;
  /** This type's custom properties — edit mode's prefill for add/remove. */
  properties: readonly {
    key: string;
    label: string;
    kind: "text" | "number" | "enum" | "boolean" | "date";
    required: boolean;
  }[];
  /** Entities of this type — derived from the graph's nodes. */
  count: number;
  origin: "built-in" | "custom";
}

export interface ConnectorRow {
  id: string;
  label: string;
  description: string;
  /** SVG stroke-dasharray, empty for solid. */
  dash: string;
  markerStart: string;
  markerEnd: string;
  weight: string;
  /** Edges of this connector — derived from the graph's edges. */
  count: number;
}

export interface TypesTemplateProps {
  kindCount: number;
  connectorCount: number;
  searchValue: string;
  onSearchChange: (value: string) => void;
  strataChips: readonly FilterBarChip[];
  onStratumToggle: (id: string) => void;
  /** Current page of (filtered) type rows. */
  typeRows: readonly TypeRow[];
  /** Filtered total across pages — feeds the honest pagination label. */
  typeTotal: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  connectorRows: readonly ConnectorRow[];
  /** Global "New type" token (`?newType=<uuid>`, Topbar/palette) — opens the
   *  create-type drawer, same query-token convention as Explore's New
   *  entity/relationship. */
  openNewTypeToken?: string;
  /** `?select=<kindId>` deep-link (command palette's kind-page: rows) —
   *  highlights + scrolls to that row, same `selectedKey` DataTable already
   *  supports for a clicked row. */
  selectTypeId?: string;
  /** Persist a new custom type — resolves once staged; rejects with a message to show inline. */
  onCreateType?: (draft: TypeDraft) => Promise<void>;
  /** Attach custom properties to an existing type (built-in included). */
  onExtendType?: (typeId: string, draft: TypeDraft) => Promise<void>;
  /** Full edit of an existing CUSTOM type — label/stratum/description/solid/properties. */
  onUpdateType?: (typeId: string, draft: TypeDraft) => Promise<void>;
  /** Delete a CUSTOM type, resolving its entities per the delete-modal's choice. */
  onDeleteType?: (typeId: string, resolution: TypeDeleteResolution) => Promise<void>;
  /** Every entity currently of the given type — feeds the delete modal's list. */
  entitiesOfType?: (typeId: string) => readonly { id: string; name: string }[];
  /** Other types an about-to-be-deleted type's entities can reassign to. */
  reassignOptions?: (typeId: string) => readonly { id: string; label: string }[];
  /** Reasons the signed-in role may not create/extend types; `{}` = it may. */
  gates?: Gates;
}

/** The mock's `connSampleSVG` — a notation sample line built from the connector meta. */
function NotationSample({ connector }: Readonly<{ connector: ConnectorRow }>) {
  const hasEnd = connector.markerEnd !== "";
  return (
    <svg width="76" height="12" aria-hidden className="text-text-muted block">
      <line
        x1={connector.markerStart === "" ? 2 : 10}
        y1={6}
        x2={hasEnd ? 64 : 74}
        y2={6}
        stroke="currentColor"
        strokeWidth={connector.weight === "w2" ? 2 : 1.4}
        strokeDasharray={connector.dash === "" ? undefined : connector.dash}
      />
      {connector.markerStart === "dot" && (
        <circle cx="5" cy="6" r="3" fill="currentColor" />
      )}
      {connector.markerStart === "diamond" && (
        <path d="M2 6 7 2 12 6 7 10 Z" fill="currentColor" />
      )}
      {hasEnd && (
        <path
          d="M64 2 74 6 64 10 Z"
          fill={connector.markerEnd === "hollow" ? "none" : "currentColor"}
          stroke="currentColor"
          strokeWidth={connector.markerEnd === "open" ? 1.6 : 1}
        />
      )}
    </svg>
  );
}

function SectionLabel({ children }: Readonly<{ children: string }>) {
  return (
    <h2 className="mt-6 mb-2.5 text-xs font-semibold uppercase tracking-[.06em] text-text-subtle">
      {children}
    </h2>
  );
}

const TYPE_COLUMNS: readonly DataTableColumn<TypeRow>[] = [
  {
    id: "type",
    header: "Type",
    width: "200px",
    render: (row) => (
      <span className="flex items-center gap-2">
        <span
          aria-hidden
          className="inline-flex w-[22px] h-[22px] rounded-md items-center justify-center shrink-0"
          style={{
            background: `color-mix(in srgb, ${row.color} 22%, transparent)`,
            color: row.color,
          }}
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="12" cy="12" r="6" />
          </svg>
        </span>
        <b>{row.label}</b>
      </span>
    ),
  },
  {
    id: "stratum",
    header: "Stratum",
    width: "120px",
    render: (row) => (
      <span className="font-medium" style={{ color: row.stratumColor }}>
        {row.stratumLabel}
      </span>
    ),
  },
  {
    id: "description",
    header: "Description",
    render: (row) => <span className="text-text-muted">{row.description}</span>,
  },
  {
    id: "count",
    header: "Entities",
    width: "90px",
    align: "right",
    render: (row) => <span className="font-mono">{row.count}</span>,
  },
  {
    id: "origin",
    header: (
      <span className="inline-flex items-center gap-1.5">
        Origin
        <Tooltip
          title="Origin — Built-in vs Custom"
          how="“New custom type” creates one."
          alignRight
        >
          Built-in types ship with Weave’s standard model and are read-only — every
          workspace shares the same grammar. Custom types are yours: created here,
          editable and deletable via the pencil/trash on their row (both stage onto a
          proposal for review, same as any other change).
        </Tooltip>
      </span>
    ),
    width: "110px",
    render: (row) =>
      row.origin === "custom" ? (
        <Pill
          variant="neutral"
          className="text-accent border-accent/45"
          title="Created by your workspace — yours to edit or delete"
        >
          Custom
        </Pill>
      ) : (
        <Pill variant="neutral" title="Ships with Weave’s standard model — read-only">
          Built-in
        </Pill>
      ),
  },
];

const CONNECTOR_COLUMNS: readonly DataTableColumn<ConnectorRow>[] = [
  {
    id: "connector",
    header: "Connector",
    width: "200px",
    render: (row) => <b>{row.label}</b>,
  },
  {
    id: "notation",
    header: "Notation",
    width: "120px",
    render: (row) => <NotationSample connector={row} />,
  },
  {
    id: "meaning",
    header: "Meaning",
    render: (row) => <span className="text-text-muted">{row.description}</span>,
  },
  {
    id: "count",
    header: "In graph",
    width: "90px",
    align: "right",
    render: (row) => <span className="font-mono">{row.count}</span>,
  },
];

type DrawerState =
  | { mode: "create" }
  | { mode: "extend"; typeId: string; label: string }
  | { mode: "edit"; typeId: string; row: TypeRow }
  | null;

/** The delete modal's "N entities are currently of this type: …" body copy —
 * pulled out so the pluralization isn't a nested ternary in JSX. */
function entitiesOfTypeCopy(entities: readonly { name: string }[]): string {
  if (entities.length === 0) return "No entities are currently of this type.";
  const noun = entities.length === 1 ? "entity is" : "entities are";
  return `${String(entities.length)} ${noun} currently of this type: ${entities
    .map((e) => e.name)
    .join(", ")}.`;
}

/** Every `?.`/`??`/ternary directly in the component body counts against
 * `TypesTemplate`'s complexity ceiling (.SPEC.md §11) same as TypeFormDrawer's
 * useState chains did — so the delete modal's derived lists are one function call. */
function deleteModalRows(
  deleting: TypeRow | null,
  entitiesOfType: TypesTemplateProps["entitiesOfType"],
  reassignOptions: TypesTemplateProps["reassignOptions"],
): {
  entities: readonly { id: string; name: string }[];
  reassignChoices: readonly { id: string; label: string }[];
} {
  if (deleting === null) return { entities: [], reassignChoices: [] };
  return {
    entities: entitiesOfType?.(deleting.id) ?? [],
    reassignChoices: reassignOptions?.(deleting.id) ?? [],
  };
}

/** Edit-mode prefill for `TypeFormDrawer` — pulled out for the same reason as
 * `deleteModalRows` above. */
function editInitial(
  drawer: DrawerState,
  strataOptions: readonly { id: string; label: string }[],
): TypeDraft | undefined {
  if (drawer === null || drawer.mode !== "edit") return undefined;
  const stratum = strataOptions.find((s) => s.label === drawer.row.stratumLabel);
  return {
    name: drawer.row.label,
    stratum: stratum === undefined ? "" : stratum.id,
    solid: drawer.row.solid,
    description: drawer.row.description,
    properties: drawer.row.properties.map((p) => ({ ...p })),
  };
}

/** Pulled out of the component so the mode dispatch doesn't count as a nested
 * ternary / add to `TypesTemplate`'s own complexity (.SPEC.md §11). `undefined`
 * when the drawer has no handler wired for its mode (nothing to run). */
function runSave(
  drawer: DrawerState,
  draft: TypeDraft,
  handlers: Readonly<
    Pick<TypesTemplateProps, "onCreateType" | "onExtendType" | "onUpdateType">
  >,
): Promise<void> | undefined {
  if (drawer === null) return handlers.onCreateType?.(draft);
  if (drawer.mode === "extend") return handlers.onExtendType?.(drawer.typeId, draft);
  if (drawer.mode === "edit") return handlers.onUpdateType?.(drawer.typeId, draft);
  return handlers.onCreateType?.(draft);
}

export function TypesTemplate({
  kindCount,
  connectorCount,
  searchValue,
  onSearchChange,
  strataChips,
  onStratumToggle,
  typeRows,
  typeTotal,
  page,
  pageSize,
  onPageChange,
  connectorRows,
  openNewTypeToken,
  selectTypeId,
  onCreateType,
  onExtendType,
  onUpdateType,
  onDeleteType,
  entitiesOfType,
  reassignOptions,
  gates = {},
}: Readonly<TypesTemplateProps>) {
  const { toast } = useToast();
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [saving, setSaving] = useState(false);
  const [drawerError, setDrawerError] = useState<string | undefined>(undefined);
  const [deleting, setDeleting] = useState<TypeRow | null>(null);
  const [resolution, setResolution] = useState<"delete" | "reassign">("delete");
  const [reassignTo, setReassignTo] = useState("");
  useOpenOnToken(openNewTypeToken, () => {
    setDrawer({ mode: "create" });
  });
  const strataOptions = strataChips
    .filter((chip) => chip.id !== "all")
    .map((chip) => ({ id: chip.id, label: chip.label }));

  const openDelete = (row: TypeRow) => {
    setDeleting(row);
    setResolution("delete");
    setReassignTo(reassignOptions?.(row.id)[0]?.id ?? "");
  };

  // Any type can gain properties — a per-row affordance opens the extend form.
  // Custom types additionally get the always-visible pencil/trash (edit/delete).
  const columns: readonly DataTableColumn<TypeRow>[] = [
    ...TYPE_COLUMNS,
    {
      id: "actions",
      header: "",
      width: "170px",
      align: "right",
      render: (row) => (
        <span
          className="flex items-center justify-end gap-1"
          onClick={(event) => {
            event.stopPropagation();
          }}
        >
          <Button
            variant="ghost"
            size="sm"
            {...gated(gates.types, TYPES_NOTE)}
            onClick={() => {
              setDrawer({ mode: "extend", typeId: row.id, label: row.label });
            }}
          >
            + property
          </Button>
          {row.origin === "custom" && (
            <>
              <IconButton
                size="xs"
                aria-label={`Edit type ${row.label}`}
                {...gated(gates.types, TYPES_NOTE)}
                onClick={() => {
                  setDrawer({ mode: "edit", typeId: row.id, row });
                }}
              >
                <PencilIcon size={12} />
              </IconButton>
              <IconButton
                size="xs"
                aria-label={`Delete type ${row.label}`}
                {...gated(gates.types, TYPES_NOTE)}
                onClick={() => {
                  openDelete(row);
                }}
              >
                <TrashIcon size={12} />
              </IconButton>
            </>
          )}
        </span>
      ),
    },
  ];

  // Drawer stays open on failure (the caller's promise rejects); a success closes it
  // and toasts "Staged onto «Canvas drafts»" — the goals-convention pattern
  // (GlossaryTemplate.tsx's `handleSaveTerm`), same auto-attach proposal every
  // canvas/entity draft lands on.
  const saveDraft = (draft: TypeDraft) => {
    const label = drawer?.mode === "extend" ? drawer.label : draft.name;
    const run = runSave(drawer, draft, { onCreateType, onExtendType, onUpdateType });
    if (run === undefined) return;
    setSaving(true);
    run
      .then(() => {
        setSaving(false);
        setDrawerError(undefined);
        setDrawer(null);
        toast("success", `“${label}” staged onto «${DRAFT_PROPOSAL_NAME}».`);
      })
      .catch((err: unknown) => {
        setSaving(false);
        setDrawerError(err instanceof Error ? err.message : "Could not stage the type.");
      });
  };

  const confirmDelete = () => {
    if (deleting === null || onDeleteType === undefined) return;
    const target = deleting;
    onDeleteType(
      target.id,
      resolution === "delete"
        ? { entities: "delete" }
        : { entities: "reassign", reassignTo },
    )
      .then(() => {
        setDeleting(null);
        toast("success", `“${target.label}” staged onto «${DRAFT_PROPOSAL_NAME}».`);
      })
      .catch((err: unknown) => {
        setDeleting(null);
        toast(
          "error",
          err instanceof Error ? err.message : "Could not stage the delete.",
        );
      });
  };

  const { entities: deleteEntities, reassignChoices } = deleteModalRows(
    deleting,
    entitiesOfType,
    reassignOptions,
  );
  const deletingLabel = deleting === null ? "" : deleting.label;

  return (
    <main className="h-full min-h-0 overflow-y-auto bg-bg">
      <div className="max-w-[1140px] mx-auto px-6 py-6">
        <PageHeader
          eyebrow="Constitution"
          title="Types"
          actions={
            <div className="flex max-w-[260px] flex-col items-end gap-1.5">
              <Button
                variant="gradient"
                size="sm"
                {...gated(gates.types, TYPES_NOTE)}
                onClick={() => {
                  setDrawer({ mode: "create" });
                }}
              >
                New custom type
              </Button>
              <PermissionNote id={TYPES_NOTE} reason={gates.types} />
            </div>
          }
          tooltip={
            <Tooltip
              title="Types — the model’s grammar"
              how="Every type carries a validation rule-set, so its entities always stay well-formed."
            >
              A type is a category of business thing, grouped into four strata: Generics
              (Domain, Actor, Driver…), Triggers (Event, Task, Gateway…), Technology
              (Component, Service…) and Data (Dataset, Fact, Field…).
            </Tooltip>
          }
          sub={
            <>
              {kindCount} built-in types across four strata, plus {connectorCount}{" "}
              connector types. Built-in types ship with Weave’s standard model and are
              read-only; Custom types are yours to shape. Data types are the semantic
              layer — the warehouse’s medallion tables (bronze → silver → gold) sit
              beneath them.
            </>
          }
        />
        <FilterBar
          searchValue={searchValue}
          onSearchChange={onSearchChange}
          searchPlaceholder="Search types & connectors…"
          searchLabel="Search types and connectors"
          chips={strataChips}
          onChipToggle={onStratumToggle}
        >
          <span className="text-md text-text-subtle">Sort: stratum</span>
        </FilterBar>
        <DataTable
          label="Types"
          columns={columns}
          rows={typeRows}
          rowKey={(row) => row.id}
          selectedKey={selectTypeId}
          empty={
            <EmptyState title="Nothing matches">
              Clear a facet or the search to see the built-in types.
            </EmptyState>
          }
          footer={
            <TablePagination
              total={typeTotal}
              page={page}
              pageSize={pageSize}
              onPageChange={onPageChange}
            />
          }
        />
        <SectionLabel>Connector types — how entities relate</SectionLabel>
        <DataTable
          label="Connector types"
          columns={CONNECTOR_COLUMNS}
          rows={connectorRows}
          rowKey={(row) => row.id}
          empty={
            <EmptyState title="Nothing matches">
              No connector type matches the search.
            </EmptyState>
          }
        />
      </div>
      {drawer !== null && (
        <TypeFormDrawer
          open
          mode={drawer.mode}
          targetLabel={drawer.mode === "extend" ? drawer.label : undefined}
          initial={editInitial(drawer, strataOptions)}
          strata={strataOptions}
          submitError={drawerError}
          saving={saving}
          onClose={() => {
            setDrawer(null);
            setDrawerError(undefined);
          }}
          onSave={saveDraft}
        />
      )}
      <ConfirmModal
        open={deleting !== null}
        title={`Delete type “${deletingLabel}”?`}
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onClose={() => {
          setDeleting(null);
        }}
        body={
          <div className="flex flex-col gap-3 text-left">
            <p className="m-0">{entitiesOfTypeCopy(deleteEntities)}</p>
            {deleteEntities.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="type-delete-resolution"
                    checked={resolution === "delete"}
                    onChange={() => {
                      setResolution("delete");
                    }}
                  />
                  Delete those entities too
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="type-delete-resolution"
                    checked={resolution === "reassign"}
                    disabled={reassignChoices.length === 0}
                    onChange={() => {
                      setResolution("reassign");
                    }}
                  />
                  Reassign them to another type
                </label>
                {resolution === "reassign" && (
                  <select
                    className="rounded-md border border-border bg-raised px-2 py-1.5 text-sm text-text"
                    value={reassignTo}
                    onChange={(event) => {
                      setReassignTo(event.target.value);
                    }}
                  >
                    {reassignChoices.map((choice) => (
                      <option key={choice.id} value={choice.id}>
                        {choice.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>
        }
      />
    </main>
  );
}
