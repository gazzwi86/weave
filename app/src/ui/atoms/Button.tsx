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

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  variant = "ghost",
  size = "sm",
  className,
  type = "button",
  ...rest
}: Readonly<ButtonProps>) {
  const classes = [
    "inline-flex items-center justify-center gap-1.5 font-semibold whitespace-nowrap cursor-pointer transition-[color,background-color,border-color,filter] duration-150",
    "disabled:opacity-50 disabled:cursor-not-allowed",
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return <button type={type} className={classes} {...rest} />;
}
