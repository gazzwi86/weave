"use client";

import { cx } from "@ui/atoms/cx";

/**
 * TablePagination — the mock's `.pagination` strip: honest
 * "Showing 1–20 of 43" summary plus `.page-btn` numbers when there is more
 * than one page. Fully callback-driven; pages are 1-based.
 */
export interface TablePaginationProps {
  /** Total row count across every page. */
  total: number;
  /** Current 1-based page. */
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}

export function TablePagination({
  total,
  page,
  pageSize,
  onPageChange,
}: Readonly<TablePaginationProps>) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const start = (page - 1) * pageSize;
  const end = Math.min(start + pageSize, total);
  const summary =
    total > 0
      ? `Showing ${String(start + 1)}–${String(end)} of ${String(total)}`
      : "Showing 0 of 0";
  return (
    <nav
      aria-label="Pagination"
      className="flex items-center gap-1 px-3 py-2.5 border-t border-border text-md text-text-subtle"
    >
      <span>{summary}</span>
      {pages > 1 && (
        <span className="flex gap-[3px] ml-auto">
          {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
            <button
              key={p}
              type="button"
              aria-current={p === page ? "page" : undefined}
              onClick={() => {
                onPageChange(p);
              }}
              className={cx(
                "min-w-[30px] h-[30px] rounded-md border text-md inline-flex items-center justify-center cursor-pointer transition-all duration-150",
                p === page
                  ? "bg-accent-soft text-accent border-accent/30 font-semibold"
                  : "bg-transparent text-text-muted border-transparent hover:bg-hover hover:text-text",
              )}
            >
              {p}
            </button>
          ))}
        </span>
      )}
    </nav>
  );
}
