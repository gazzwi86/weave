import { ProgressBar } from "@ui/atoms/ProgressBar";
import { cx } from "@ui/atoms/cx";

/**
 * ReviewProgress — the proposal head's review meter (mock `.prog` + the mono
 * "n/total reviewed" count).
 *
 * PROGRESS IS DECISIONS, NOT TICKS (2026-07-31). It used to count a `reviewed`
 * checkbox nothing persisted; it now counts the review that actually happened —
 * accepted plus rejected, out of every change — with the fill segmented so the two
 * are distinguishable: green for what is going to main, amber for what is not.
 * Percentages are derived, never passed in.
 */
export interface ReviewProgressProps {
  accepted: number;
  rejected: number;
  total: number;
  className?: string;
}

export function ReviewProgress({
  accepted,
  rejected,
  total,
  className,
}: Readonly<ReviewProgressProps>) {
  const decided = accepted + rejected;
  const pct = (n: number) => (total === 0 ? 0 : (n / total) * 100);
  const label = `${String(decided)}/${String(total)} reviewed`;
  return (
    <span className={cx("flex min-w-[120px] items-center gap-[7px]", className)}>
      <ProgressBar
        value={Math.round(pct(decided))}
        label={label}
        segments={[
          { width: pct(accepted), className: "bg-success" },
          { width: pct(rejected), className: "bg-warn" },
        ]}
        className="min-w-[60px] max-w-[180px] flex-1"
      />
      <span className="whitespace-nowrap font-mono text-xs text-text-subtle">
        {label}
      </span>
    </span>
  );
}

/** Accepted / rejected / total across a proposal's changes — the meter's only input. */
export function reviewCounts(
  changes: readonly { status?: "pending" | "accepted" | "rejected" }[],
): { accepted: number; rejected: number; total: number } {
  return {
    accepted: changes.filter((c) => c.status === "accepted").length,
    rejected: changes.filter((c) => c.status === "rejected").length,
    total: changes.length,
  };
}
