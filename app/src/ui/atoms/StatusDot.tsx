/**
 * StatusDot — the mock's 8px round color dot (`.kchip .dot`, `.cdot`).
 * Decorative unless a `label` is given, then it's announced as an image.
 */
export interface StatusDotProps {
  /** Any CSS color — usually a token var like `var(--color-success)`. */
  color: string;
  /** Diameter in px. */
  size?: number;
  /** Accessible name; omit for purely decorative dots. */
  label?: string;
  className?: string;
}

export function StatusDot({
  color,
  size = 8,
  label,
  className,
}: Readonly<StatusDotProps>) {
  return (
    <span
      role={label === undefined ? undefined : "img"}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      className={["inline-block rounded-full shrink-0", className]
        .filter(Boolean)
        .join(" ")}
      style={{ width: size, height: size, background: color }}
    />
  );
}
