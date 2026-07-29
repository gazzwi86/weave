import type { ButtonHTMLAttributes } from "react";

/**
 * Button — the mock's three button treatments:
 * - `gradient` = `.btn-grad` (accent gradient, dark ink) — primary actions
 * - `ghost`    = `.ghost-btn` (transparent, strong border, accent on hover)
 * - `line`     = `.btn-line` (raised hover surface, strong border)
 */
export type ButtonVariant = "gradient" | "ghost" | "line";
export type ButtonSize = "sm" | "md";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  gradient: "bg-accent-gradient text-on-accent hover:brightness-110",
  ghost:
    "bg-transparent border border-border-strong text-text-muted hover:text-text hover:border-accent hover:bg-hover",
  line: "bg-hover border border-border-strong text-text hover:border-accent",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-[26px] px-[9px] text-sm rounded-sm",
  md: "h-8 px-4 text-md rounded-md",
};

/**
 * The permission-gated state (see ./PermissionNote.tsx) — the disabled row of
 * docs/standards/design/components.md verbatim: surface fill, `text-subtle`
 * ink (4.95:1 on surface, AA), plain border. It REPLACES the variant classes
 * rather than layering over them, because `bg-surface` and `bg-accent-gradient`
 * are both background utilities and which one wins would come down to Tailwind's
 * emission order, not to anything written here.
 */
const GATED_CLASSES =
  "bg-surface border border-border text-text-subtle cursor-not-allowed";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  variant = "ghost",
  size = "sm",
  className,
  type = "button",
  onClick,
  ...rest
}: Readonly<ButtonProps>) {
  // `aria-disabled` is the permission gate. The button stays in the tab order and
  // stays announced, but must not ACT — dropping onClick is what makes it inert,
  // and without that a Contributor still clicks Merge and still gets the 403.
  const isGated = rest["aria-disabled"] === true || rest["aria-disabled"] === "true";
  const classes = [
    "inline-flex items-center justify-center gap-1.5 font-semibold whitespace-nowrap transition-[color,background-color,border-color,filter] duration-150",
    "disabled:opacity-50 disabled:cursor-not-allowed",
    isGated ? GATED_CLASSES : `cursor-pointer ${VARIANT_CLASSES[variant]}`,
    SIZE_CLASSES[size],
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type={type}
      className={classes}
      onClick={isGated ? undefined : onClick}
      {...rest}
    />
  );
}
