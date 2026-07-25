import { cx } from "./cx";

/**
 * SeverityBadge — the mock's `.sev .sev-*` pills (rules/audit): leading 6px
 * dot + severity word. `critical`/`normal` reuse the violation/info looks,
 * exactly as the mock does.
 */
export type Severity = "violation" | "warning" | "info" | "critical" | "normal";

const SEVERITY_CLASSES: Record<Severity, { badge: string; dot: string }> = {
  violation: { badge: "text-danger bg-danger/12", dot: "bg-danger" },
  critical: { badge: "text-danger bg-danger/12", dot: "bg-danger" },
  warning: { badge: "text-warn bg-warn/12", dot: "bg-warn" },
  info: { badge: "text-text-muted bg-overlay", dot: "bg-text-subtle" },
  normal: { badge: "text-text-muted bg-overlay", dot: "bg-text-subtle" },
};

export interface SeverityBadgeProps {
  severity: Severity;
  className?: string;
}

export function SeverityBadge({ severity, className }: Readonly<SeverityBadgeProps>) {
  const { badge, dot } = SEVERITY_CLASSES[severity];
  return (
    <span
      className={cx(
        "inline-flex items-center gap-[5px] text-xs font-semibold px-2 py-[2px] rounded-full",
        badge,
        className,
      )}
    >
      <span aria-hidden className={cx("w-1.5 h-1.5 rounded-full", dot)} />
      {severity}
    </span>
  );
}
