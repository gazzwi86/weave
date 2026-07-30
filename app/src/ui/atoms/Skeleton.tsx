/**
 * Skeleton — loading placeholder block on the overlay surface. Not in the
 * mock; minimal, token-only, hidden from assistive tech.
 */
export interface SkeletonProps {
  /** CSS width, e.g. 120 or "100%". */
  width?: number | string;
  /** CSS height. */
  height?: number | string;
  className?: string;
}

export function Skeleton({
  width = "100%",
  height = 12,
  className,
}: Readonly<SkeletonProps>) {
  return (
    <span
      aria-hidden
      className={["block animate-pulse rounded-md bg-overlay", className]
        .filter(Boolean)
        .join(" ")}
      style={{ width, height }}
    />
  );
}
