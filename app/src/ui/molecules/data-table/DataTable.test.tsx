import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DataTable } from "./DataTable";
import type { DataTableColumn } from "./DataTable";

interface Row {
  id: string;
  name: string;
  count: number;
}

const COLUMNS: DataTableColumn<Row>[] = [
  { id: "name", header: "Name", render: (row) => row.name },
  {
    id: "count",
    header: "Entities",
    width: "90px",
    align: "right",
    render: (row) => row.count,
  },
];

const ROWS: Row[] = [
  { id: "process", name: "Process", count: 12 },
  { id: "system", name: "System", count: 7 },
];

describe("DataTable", () => {
  it("renders headers and cells", () => {
    render(
      <DataTable columns={COLUMNS} rows={ROWS} rowKey={(r) => r.id} label="Types" />,
    );
    const table = screen.getByRole("table", { name: "Types" });
    expect(table).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Entities" }).className).toContain(
      "text-right",
    );
    expect(screen.getByText("Process")).toBeTruthy();
    // no onRowClick → rows are not focusable
    expect(screen.getByText("Process").closest("tr")?.hasAttribute("tabindex")).toBe(
      false,
    );
  });

  it("rowlink: click and Enter both activate, selected row is highlighted", () => {
    const onRowClick = vi.fn();
    render(
      <DataTable
        columns={COLUMNS}
        rows={ROWS}
        rowKey={(r) => r.id}
        onRowClick={onRowClick}
        selectedKey="system"
      />,
    );
    const processRow = screen.getByText("Process").closest("tr");
    if (!processRow) throw new Error("row not found");
    expect(processRow.tabIndex).toBe(0);
    fireEvent.click(processRow);
    fireEvent.keyDown(processRow, { key: "Enter" });
    expect(onRowClick).toHaveBeenCalledTimes(2);
    expect(onRowClick).toHaveBeenCalledWith(ROWS[0]);
    expect(screen.getByText("System").closest("tr")?.className).toContain(
      "bg-accent-soft",
    );
  });

  it("renders the expanded panel only for expandedKey", () => {
    render(
      <DataTable
        columns={COLUMNS}
        rows={ROWS}
        rowKey={(r) => r.id}
        onRowClick={vi.fn()}
        expandedKey="system"
        renderExpanded={(row) => <div>{row.name} detail</div>}
      />,
    );
    expect(screen.getByText("System detail")).toBeTruthy();
    expect(screen.queryByText("Process detail")).toBeNull();
    expect(screen.getByText("System").closest("tr")?.getAttribute("aria-expanded")).toBe(
      "true",
    );
  });

  it("scrolls the selectedKey row into view (a deep-link's row, not just a click)", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(
      <DataTable
        columns={COLUMNS}
        rows={ROWS}
        rowKey={(r) => r.id}
        selectedKey="system"
      />,
    );
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" });
  });

  it("shows the empty slot and footer when there are no rows", () => {
    render(
      <DataTable
        columns={COLUMNS}
        rows={[]}
        rowKey={(r: Row) => r.id}
        empty={<span>Nothing matches</span>}
        footer={<div>footer here</div>}
      />,
    );
    expect(screen.getByText("Nothing matches")).toBeTruthy();
    expect(screen.getByText("footer here")).toBeTruthy();
  });
});
