import type { ReactNode } from "react";

import { cx } from "@ui/atoms/cx";

/**
 * StatCard — the mock's `.stat-card` KPI tile: big mono value (`.sv`) with
 * accent variants (`.sv.ok` green, `.sv.bad` violation red, warn amber),
 * muted label (`.sl`), optional fine-print sublabel. The mock explains KPIs
 * with a native `title` hover — pass `title` through for the same.
 */
export type StatCardAccent = "default" | "ok" | "warn" | "bad";

const ACCENT_CLASSES: Record<StatCardAccent, string> = {
  default: "text-text",
  ok: "text-success",
  warn: "text-warn",
  bad: "text-danger",
};

export interface StatCardProps {
  value: ReactNode;
  label: ReactNode;
  /** Extra fine print under the label. */
  sublabel?: ReactNode;
  accent?: StatCardAccent;
  /** Plain-language explainer, shown as the native hover tip (as the mock does). */
  title?: string;
  className?: string;
}

export function StatCard({
  value,
  label,
  sublabel,
  accent = "default",
  title,
  className,
}: Readonly<StatCardProps>) {
  return (
    <div
      title={title}
      className={cx("bg-surface border border-border rounded-lg p-3.5", className)}
    >
      <div className={cx("font-mono text-[28px] font-semibold", ACCENT_CLASSES[accent])}>
        {value}
      </div>
      <div className="text-sm text-text-muted mt-0.5">{label}</div>
      {sublabel !== undefined && (
        <div className="text-xs text-text-subtle mt-0.5">{sublabel}</div>
      )}
    </div>
  );
}
