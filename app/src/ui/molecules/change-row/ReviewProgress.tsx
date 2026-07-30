import { ProgressBar } from "@ui/atoms/ProgressBar";
import { cx } from "@ui/atoms/cx";

/**
 * ReviewProgress — the proposal head's reviewed meter (mock `.prog` + mono
 * "n/total reviewed" count). Percentage is derived, never passed in.
 */
export interface ReviewProgressProps {
  reviewed: number;
  total: number;
  className?: string;
}

export function ReviewProgress({
  reviewed,
  total,
  className,
}: Readonly<ReviewProgressProps>) {
  const label = `${String(reviewed)}/${String(total)} reviewed`;
  return (
    <span className={cx("flex min-w-[120px] items-center gap-[7px]", className)}>
      <ProgressBar
        value={total === 0 ? 0 : Math.round((reviewed / total) * 100)}
        label={label}
        className="min-w-[60px] max-w-[180px] flex-1"
      />
      <span className="whitespace-nowrap font-mono text-xs text-text-subtle">
        {label}
      </span>
    </span>
  );
}
