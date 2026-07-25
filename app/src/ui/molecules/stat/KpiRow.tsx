import type { ReactNode } from "react";

import { cx } from "@ui/atoms/cx";

/**
 * KpiRow — the mock's `.kpi-row` equal-column grid of `StatCard`s
 * (3-up on rules, 4-up on audit/billing).
 */
export interface KpiRowProps {
  /** Grid column count (the mock uses 3 or 4). */
  columns?: number;
  children: ReactNode;
  className?: string;
}

export function KpiRow({ columns = 3, children, className }: Readonly<KpiRowProps>) {
  return (
    <div
      className={cx("grid gap-3 mb-4", className)}
      style={{ gridTemplateColumns: `repeat(${String(columns)}, minmax(0, 1fr))` }}
    >
      {children}
    </div>
  );
}
