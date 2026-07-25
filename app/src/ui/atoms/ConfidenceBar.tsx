import { cx } from "./cx";

/**
 * ConfidenceBar — the mock's `.conf-bar` (AI mutation confidence): 4px track,
 * fill colored by confidence band (≥90 success / ≥70 warn / else danger),
 * mono percentage with a "low confidence" callout under 70.
 */
export interface ConfidenceBarProps {
  /** Confidence percentage, 0–100. */
  value: number;
  className?: string;
}

export function confidenceColor(value: number): string {
  if (value >= 90) return "var(--color-success)";
  if (value >= 70) return "var(--color-warn)";
  return "var(--color-danger)";
}

export function ConfidenceBar({ value, className }: Readonly<ConfidenceBarProps>) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <span className={cx("flex items-center gap-[7px]", className)}>
      <span
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Confidence"
        className="flex-1 max-w-[120px] h-1 rounded-[2px] bg-overlay overflow-hidden"
      >
        <span
          className="block h-full rounded-[2px]"
          style={{ width: `${String(clamped)}%`, background: confidenceColor(clamped) }}
        />
      </span>
      <span className="font-mono text-[11px] text-text-subtle whitespace-nowrap">
        {clamped}%{clamped < 70 && " · low confidence"}
      </span>
    </span>
  );
}
