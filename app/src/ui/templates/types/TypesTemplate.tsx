"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { PermissionNote, gated } from "@ui/atoms/PermissionNote";
import { Pill } from "@ui/atoms/Pill";
import { Tooltip } from "@ui/atoms/Tooltip";
import { DataTable, type DataTableColumn } from "@ui/molecules/data-table/DataTable";
import { TablePagination } from "@ui/molecules/data-table/TablePagination";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { FilterBar, type FilterBarChip } from "@ui/molecules/filter-bar/FilterBar";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { useOpenOnToken } from "@ui/templates/workspace-shell/useOpenOnToken";

import type { Gates } from "../permissions";
import { TypeFormDrawer, type TypeDraft } from "./TypeFormDrawer";

/** Literal id — this template renders once per page, so it cannot collide. */
const TYPES_NOTE = "gate-types-write";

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
  /** Persist a new custom type (mock: optional — the form works standalone). */
  onCreateType?: (draft: TypeDraft) => void;
  /** Attach custom properties to an existing type (built-in included). */
  onExtendType?: (typeId: string, draft: TypeDraft) => void;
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
          editable, deletable.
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
  onCreateType,
  onExtendType,
  gates = {},
}: Readonly<TypesTemplateProps>) {
  const [drawer, setDrawer] = useState<
    { mode: "create" } | { mode: "extend"; typeId: string; label: string } | null
  >(null);
  useOpenOnToken(openNewTypeToken, () => {
    setDrawer({ mode: "create" });
  });
  const strataOptions = strataChips
    .filter((chip) => chip.id !== "all")
    .map((chip) => ({ id: chip.id, label: chip.label }));

  // Any type can gain properties — a per-row affordance opens the extend form.
  const columns: readonly DataTableColumn<TypeRow>[] = [
    ...TYPE_COLUMNS,
    {
      id: "actions",
      header: "",
      width: "120px",
      align: "right",
      render: (row) => (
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
      ),
    },
  ];

  const saveDraft = (draft: TypeDraft) => {
    if (drawer?.mode === "extend") onExtendType?.(drawer.typeId, draft);
    else onCreateType?.(draft);
    setDrawer(null);
  };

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
          strata={strataOptions}
          onClose={() => {
            setDrawer(null);
          }}
          onSave={saveDraft}
        />
      )}
    </main>
  );
}
