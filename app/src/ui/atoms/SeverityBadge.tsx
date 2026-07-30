import { cx } from "./cx";

/**
 * SeverityBadge — the mock's `.sev .sev-*` pills (rules/audit): leading 6px
 * dot + severity word. `critical`/`normal` reuse the violation/info looks,
 * exactly as the mock does.
 */
export type Severity = "violation" | "warning" | "info" | "critical" | "normal";

/*
 * The danger tint is 8%, not 12%, for the reason docs/standards/design/color.md
 * already records for the ProposalCard DEL chip: `--color-danger` #EF4444 is the
 * darkest status hue, so its own tint lightens the backdrop faster than the text.
 * 12% measured 4.4:1 on `--color-surface` (axe, serious ×3 on /governance,
 * 2026-07-30); 8% is 4.59:1 and clears the 4.5 body floor at this 11.5px size.
 * ponytail: 8% clears it on `bg`/`surface` only — on `--color-raised` it is 4.33,
 * the same shape of usage rule color.md states for text-subtle on `overlay`. If a
 * danger badge ever has to sit on `raised`, lift the token, don't thin the tint.
 */
const SEVERITY_CLASSES: Record<Severity, { badge: string; dot: string }> = {
  violation: { badge: "text-danger bg-danger/8", dot: "bg-danger" },
  critical: { badge: "text-danger bg-danger/8", dot: "bg-danger" },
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
