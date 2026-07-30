/**
 * Spinner — loading indicator in the app's visual language (accent arc on a
 * border-strong ring). Not in the mock; kept minimal and token-only.
 */
export interface SpinnerProps {
  /** Diameter in px. */
  size?: number;
  label?: string;
  className?: string;
}

export function Spinner({
  size = 16,
  label = "Loading",
  className,
}: Readonly<SpinnerProps>) {
  return (
    <span
      role="status"
      aria-label={label}
      className={[
        "inline-block animate-spin rounded-full border-2 border-border-strong border-t-accent",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ width: size, height: size }}
    />
  );
}
