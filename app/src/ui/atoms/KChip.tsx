import type { ButtonHTMLAttributes } from "react";

import { cx } from "./cx";

/**
 * KChip — the mock's `.kchip` filter chip (legend kinds, provenance types,
 * member roles…). `active` = `.kchip.on`, `dimmed` = `.kchip.off`.
 */
export interface KChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
  /** Faded "filtered out" state (`.kchip.off`). */
  dimmed?: boolean;
  /** Leading 8px dot, any CSS color (stratum/kind hue). */
  dotColor?: string;
  count?: number;
}

export function KChip({
  label,
  active = false,
  dimmed = false,
  dotColor,
  count,
  className,
  type = "button",
  ...rest
}: Readonly<KChipProps>) {
  return (
    <button
      type={type}
      aria-pressed={active}
      className={cx(
        "inline-flex items-center gap-1.5 px-[9px] py-1 rounded-full text-sm font-medium border cursor-pointer transition-all duration-150 hover:border-accent",
        active
          ? "border-accent text-accent bg-accent-soft"
          : "border-border-strong text-text-muted bg-raised",
        dimmed && "opacity-[.38]",
        className,
      )}
      {...rest}
    >
      {dotColor !== undefined && (
        <span
          aria-hidden
          className="w-2 h-2 rounded-full"
          style={{ background: dotColor }}
        />
      )}
      {label}
      {/* No opacity dim: muted at 60% over --color-raised is 2.91:1, below AA. */}
      {count !== undefined && <span>{count}</span>}
    </button>
  );
}
