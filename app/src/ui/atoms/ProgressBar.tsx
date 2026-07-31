import { cx } from "./cx";

/**
 * ProgressBar — the mock's `.prog` review-progress track (6px, accent fill).
 *
 * `segments` splits the fill into coloured runs instead of one accent bar: review
 * progress is accepted AND rejected, and a single hue cannot say which is which. The
 * widths are absolute percentages of the track, so they sum to `value`; `value` stays
 * the one number assistive tech is told, because "62% reviewed" is the fact, and how
 * that 62 divides is a visual detail the label already carries.
 */
export interface ProgressBarProps {
  /** 0–100. */
  value: number;
  /** Accessible name, e.g. "12/18 reviewed". */
  label?: string;
  className?: string;
  segments?: readonly { width: number; className: string }[];
}

export function ProgressBar({
  value,
  label,
  className,
  segments,
}: Readonly<ProgressBarProps>) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <span
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      className={cx(
        "flex h-1.5 rounded-[3px] bg-overlay overflow-hidden",
        segments === undefined && "block",
        className,
      )}
    >
      {segments === undefined ? (
        <span
          className="block h-full rounded-[3px] bg-accent transition-[width] duration-300"
          style={{ width: `${String(clamped)}%` }}
        />
      ) : (
        segments.map((s) => (
          <span
            key={s.className}
            className={cx("h-full transition-[width] duration-300", s.className)}
            style={{ width: `${String(Math.min(100, Math.max(0, s.width)))}%` }}
          />
        ))
      )}
    </span>
  );
}
