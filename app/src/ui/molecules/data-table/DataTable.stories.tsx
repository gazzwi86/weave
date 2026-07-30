import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { expect, fn } from "storybook/test";

import { Pill } from "@ui/atoms/Pill";
import { SeverityBadge } from "@ui/atoms/SeverityBadge";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";

import { DataTable } from "./DataTable";
import type { DataTableColumn } from "./DataTable";
import { TablePagination } from "./TablePagination";

interface EntityRow {
  id: string;
  name: string;
  iri: string;
  type: string;
  typeColor: string;
  status: "published" | "unconfirmed";
  steward: string;
  updated: string;
}

const ENTITIES: EntityRow[] = [
  {
    id: "morning-service",
    name: "Morning service",
    iri: "bellbird:morning-service",
    type: "Process",
    typeColor: "var(--color-kind-process)",
    status: "published",
    steward: "Shelley Nguyen",
    updated: "2h",
  },
  {
    id: "flat-white",
    name: "Flat white",
    iri: "bellbird:flat-white",
    type: "Service",
    typeColor: "var(--color-kind-service)",
    status: "published",
    steward: "Marco Attard",
    updated: "2d",
  },
  {
    id: "square-pos",
    name: "Square POS",
    iri: "bellbird:square-pos",
    type: "System",
    typeColor: "var(--color-kind-system)",
    status: "published",
    steward: "Gareth Williams",
    updated: "5d",
  },
  {
    id: "allergen-matrix",
    name: "Allergen matrix",
    iri: "bellbird:allergen-matrix",
    type: "Data asset",
    typeColor: "var(--color-kind-dataasset)",
    status: "unconfirmed",
    steward: "Weave agent",
    updated: "1d",
  },
];

const ENTITY_COLUMNS: DataTableColumn<EntityRow>[] = [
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
    render: (row) => <span style={{ color: row.typeColor }}>{row.type}</span>,
  },
  {
    id: "status",
    header: "Status",
    width: "110px",
    render: (row) => <Pill variant={row.status}>{row.status}</Pill>,
  },
  {
    id: "steward",
    header: "Steward",
    width: "130px",
    render: (row) => <span className="text-text-muted">{row.steward}</span>,
  },
  {
    id: "updated",
    header: "Updated",
    width: "100px",
    render: (row) => (
      <span className="font-mono text-sm text-text-muted">{row.updated}</span>
    ),
  },
];

const meta = {
  title: "Molecules/DataTable",
  component: DataTable,
  args: {
    columns: ENTITY_COLUMNS,
    rows: ENTITIES,
    rowKey: (row) => row.id,
    label: "Entities",
  },
} satisfies Meta<typeof DataTable<EntityRow>>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Plain table — no row interaction (mock's connector-types table). */
export const Static: Story = {};

/**
 * `tr.rowlink` — clickable, focusable rows with the `.sel` highlight
 * (mock's Entities screen) and the pagination footer inside the card.
 */
export const RowLink: Story = {
  args: {
    onRowClick: fn(),
    selectedKey: "square-pos",
    footer: (
      <TablePagination
        total={ENTITIES.length}
        page={1}
        pageSize={20}
        onPageChange={fn()}
      />
    ),
  },
  play: async ({ args, canvas, userEvent }) => {
    const nameCell = canvas.getByText("Flat white");
    const row = nameCell.closest("tr");
    await expect(row).not.toBeNull();
    if (!row) return;
    await userEvent.click(row);
    await expect(args.onRowClick).toHaveBeenCalledWith(
      expect.objectContaining({ id: "flat-white" }),
    );
    // keyboard: the row is focusable and Enter activates it
    row.focus();
    await expect(row).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onRowClick).toHaveBeenCalledTimes(2);
  },
};

interface RuleRow {
  id: string;
  message: string;
  target: string;
  severity: "violation" | "warning";
  fails: number;
  detail: string;
}

const RULES: RuleRow[] = [
  {
    id: "DatasetClassificationShape",
    message: "Every dataset and field must carry a data classification.",
    target: "Data asset",
    severity: "violation",
    fails: 3,
    detail:
      "Focus node bellbird:loyalty-export — path bellbird:classification is missing. Source: Data Governance Policy v2 §4.",
  },
  {
    id: "AllergenMatrixShape",
    message: "Allergen information should be linked for every menu item.",
    target: "Service",
    severity: "warning",
    fails: 2,
    detail:
      "Focus node bellbird:banana-bread — no allergen record linked. Source: Food Safety Manual v2 §4.1.",
  },
];

const RULE_COLUMNS: DataTableColumn<RuleRow>[] = [
  {
    id: "rule",
    header: "Rule",
    render: (row) => <b className="font-mono text-sm">{row.id}</b>,
  },
  {
    id: "message",
    header: "Plain-English rule",
    render: (row) => <span className="text-text-muted">“{row.message}”</span>,
  },
  { id: "target", header: "Applies to", width: "110px", render: (row) => row.target },
  {
    id: "severity",
    header: "Severity",
    width: "110px",
    render: (row) => <SeverityBadge severity={row.severity} />,
  },
  {
    id: "fails",
    header: "Results",
    width: "80px",
    align: "right",
    render: (row) => (
      <span
        className={
          row.severity === "violation"
            ? "font-semibold text-danger"
            : "font-semibold text-warn"
        }
      >
        {row.fails}
      </span>
    ),
  },
];

function ExpandableDemo() {
  const [expandedKey, setExpandedKey] = useState<string | undefined>(RULES[0]?.id);
  return (
    <DataTable
      columns={RULE_COLUMNS}
      rows={RULES}
      rowKey={(row) => row.id}
      label="Rules"
      expandedKey={expandedKey}
      onRowClick={(row) => {
        setExpandedKey((current) => (current === row.id ? undefined : row.id));
      }}
      renderExpanded={(row) => (
        <div className="px-4 py-3.5 text-md text-text">
          {row.severity === "violation" ? "⛔" : "⚠"} {row.detail}
        </div>
      )}
    />
  );
}

/** `.viol-row` — row click toggles an expanded detail panel (mock's Rules screen). */
export const ExpandableRows: Story = {
  render: () => <ExpandableDemo />,
  play: async ({ canvas, userEvent }) => {
    // first rule starts expanded
    await expect(canvas.getByText(/loyalty-export/)).toBeVisible();
    const row = canvas.getByText("AllergenMatrixShape").closest("tr");
    if (!row) return;
    await expect(row).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(row);
    await expect(row).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByText(/banana-bread/)).toBeVisible();
  },
};

/** Empty slot — composed with the `EmptyState` molecule. */
export const Empty: Story = {
  args: {
    rows: [],
    empty: (
      <EmptyState icon="search" title="Nothing matches">
        Clear a facet or the search to see entities again.
      </EmptyState>
    ),
    footer: <TablePagination total={0} page={1} pageSize={20} onPageChange={fn()} />,
  },
};
