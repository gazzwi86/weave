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

/*
 * `dimmed` USED TO BE `opacity-[.38]`, WHICH MEASURED 1.81:1 — axe, serious, ×5 on
 * /settings/members (2026-07-30). Opacity on text can never clear AA: it fades the
 * foreground toward the background by construction, so the ratio collapses no
 * matter which text token is underneath. The faded look is now made of real
 * colours instead — `--color-text-subtle` on `--color-raised` is 4.67:1
 * (docs/standards/design/color.md) with the soft border a step back from
 * border-strong — so it still reads as "filtered out" and is still readable.
 * Exactly the substitution the permission-gating work made for disabled controls.
 *
 * One entry wins outright rather than layering conflicting utilities: Tailwind
 * resolves `text-text-muted` vs `text-text-subtle` by CSS source order, not by
 * the order they appear in a className, so overriding by appending is a coin flip.
 */
const TONE = {
  active: "border-accent text-accent bg-accent-soft",
  dimmed: "border-border-soft text-text-subtle bg-raised",
  base: "border-border-strong text-text-muted bg-raised",
} as const;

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
  let tone: keyof typeof TONE = "base";
  if (dimmed) tone = "dimmed";
  if (active) tone = "active";
  return (
    <button
      type={type}
      aria-pressed={active}
      className={cx(
        "inline-flex items-center gap-1.5 px-[9px] py-1 rounded-full text-sm font-medium border cursor-pointer transition-all duration-150 hover:border-accent",
        TONE[tone],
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
