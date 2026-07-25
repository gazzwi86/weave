import { cx } from "./cx";

/** ProgressBar — the mock's `.prog` review-progress track (6px, accent fill). */
export interface ProgressBarProps {
  /** 0–100. */
  value: number;
  /** Accessible name, e.g. "12/18 reviewed". */
  label?: string;
  className?: string;
}

export function ProgressBar({ value, label, className }: Readonly<ProgressBarProps>) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <span
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      className={cx("block h-1.5 rounded-[3px] bg-overlay overflow-hidden", className)}
    >
      <span
        className="block h-full rounded-[3px] bg-accent transition-[width] duration-300"
        style={{ width: `${String(clamped)}%` }}
      />
    </span>
  );
}
