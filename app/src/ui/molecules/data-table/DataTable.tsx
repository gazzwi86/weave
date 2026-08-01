"use client";

import { Fragment, useEffect, useRef } from "react";
import type { ReactNode } from "react";

import { cx } from "@ui/atoms/cx";

/**
 * DataTable — the mock's `.table-card > .data-table` list pattern: surface
 * card, uppercase header row, hoverable body rows. Optional behaviours:
 * - `onRowClick` turns rows into the mock's `tr.rowlink` (focusable, Enter
 *   activates, accent focus ring, `.sel` highlight via `selectedKey`).
 *   `selectedKey` also scrolls that row into view — a palette `?select=`
 *   deep-link can hand a row a highlight the instant it lands, whichever
 *   page it's on.
 * - `renderExpanded` + `expandedKey` render the mock's `.viol-row` detail
 *   panel under the expanded row (controlled by the caller).
 * - `empty` fills the body when there are no rows; `footer` (usually
 *   `TablePagination`) renders inside the card below the table.
 */
export interface DataTableColumn<Row> {
  id: string;
  /** Header cell — omit for the trailing blank actions column. */
  header?: ReactNode;
  /** Fixed width, e.g. `"120px"` (the mock pins secondary columns). */
  width?: string;
  align?: "left" | "right";
  render: (row: Row) => ReactNode;
}

export interface DataTableProps<Row> {
  columns: readonly DataTableColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** Accessible name for the table. */
  label?: string;
  onRowClick?: (row: Row) => void;
  /** Key of the highlighted row (`.rowlink.sel`). */
  selectedKey?: string;
  /** Key of the row whose `renderExpanded` panel is open. */
  expandedKey?: string;
  renderExpanded?: (row: Row) => ReactNode;
  /** Shown across all columns when `rows` is empty. */
  empty?: ReactNode;
  /** Rendered inside the card after the table — `TablePagination` goes here. */
  footer?: ReactNode;
}

const CELL_PADDING = "px-3 py-[9px]";

export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  label,
  onRowClick,
  selectedKey,
  expandedKey,
  renderExpanded,
  empty,
  footer,
}: Readonly<DataTableProps<Row>>) {
  const clickable = onRowClick !== undefined;
  const bodyRef = useRef<HTMLTableSectionElement>(null);

  // Deep-link support: a row selected by id (not just clicked) still scrolls
  // into view — jsdom has no layout engine, so scrollIntoView is a no-op
  // there (same convention as CommandPalette.tsx's own scrollIntoView call).
  useEffect(() => {
    if (selectedKey === undefined) return;
    // Compare attributes directly rather than building a CSS selector out of
    // `selectedKey` — ids can carry characters (":", quotes) a naive selector
    // string would mis-parse.
    const row = [...(bodyRef.current?.querySelectorAll("[data-row-key]") ?? [])].find(
      (el) => el.getAttribute("data-row-key") === selectedKey,
    );
    // jsdom doesn't implement scrollIntoView — guard instead of calling it
    // unconditionally, so tests that don't stub it stay a no-op there.
    if (typeof row?.scrollIntoView === "function") {
      row.scrollIntoView({ block: "center" });
    }
  }, [selectedKey]);

  return (
    <div className="bg-surface border border-border rounded-lg overflow-hidden">
      <table className="w-full border-collapse text-md" aria-label={label}>
        <thead>
          <tr>
            {columns.map((col) => (
              <th
                key={col.id}
                scope="col"
                style={col.width !== undefined ? { width: col.width } : undefined}
                className={cx(
                  "text-xs font-semibold tracking-[.05em] uppercase text-text-subtle border-b border-border-strong",
                  CELL_PADDING,
                  col.align === "right" ? "text-right" : "text-left",
                )}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody ref={bodyRef}>
          {rows.length === 0 && empty !== undefined && (
            <tr>
              <td colSpan={columns.length} className="px-3 py-[26px]">
                {empty}
              </td>
            </tr>
          )}
          {rows.map((row) => {
            const key = rowKey(row);
            const expanded = renderExpanded !== undefined && key === expandedKey;
            return (
              <Fragment key={key}>
                <tr
                  data-row-key={key}
                  tabIndex={clickable ? 0 : undefined}
                  onClick={
                    onRowClick
                      ? () => {
                          onRowClick(row);
                        }
                      : undefined
                  }
                  onKeyDown={
                    onRowClick
                      ? (event) => {
                          if (event.key === "Enter") onRowClick(row);
                        }
                      : undefined
                  }
                  aria-expanded={
                    clickable && renderExpanded !== undefined ? expanded : undefined
                  }
                  className={cx(
                    "transition-colors duration-100 hover:bg-hover",
                    clickable &&
                      "cursor-pointer focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2",
                    key === selectedKey && "bg-accent-soft",
                  )}
                >
                  {columns.map((col) => (
                    <td
                      key={col.id}
                      // Named so tests can target a column by meaning rather than by
                      // position: the visual baseline masks the relative-time column,
                      // and an `nth-child(5)` mask silently slid onto the wrong column
                      // the moment a new one was inserted before it.
                      data-column={col.id}
                      className={cx(
                        "border-b border-border text-text",
                        CELL_PADDING,
                        col.align === "right" && "text-right",
                      )}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
                {expanded && (
                  <tr className="bg-raised">
                    <td colSpan={columns.length} className="p-0 border-b border-border">
                      {renderExpanded(row)}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {footer}
    </div>
  );
}
