import type { HTMLAttributes } from "react";

import { cx } from "./cx";

/**
 * Pill — the mock's two pill treatments:
 * - `neutral` = `.pill` (tiny count/label pill on overlay surface)
 * - status variants = `.status-pill .status-*` (published/unconfirmed/open/draft/merged)
 * Severity pills are their own atom — see `SeverityBadge`.
 */
export type PillVariant =
  | "neutral"
  | "published"
  | "unconfirmed"
  | "open"
  | "draft"
  | "merged";

const VARIANT_CLASSES: Record<PillVariant, string> = {
  neutral:
    "text-xs font-semibold px-1.5 py-px tracking-[0.02em] bg-overlay text-text-subtle border border-border-strong",
  published: "text-sm font-medium px-[9px] py-[2px] text-success bg-success/12",
  merged: "text-sm font-medium px-[9px] py-[2px] text-success bg-success/12",
  draft: "text-sm font-medium px-[9px] py-[2px] text-warn bg-warn/12",
  open: "text-sm font-medium px-[9px] py-[2px] text-accent bg-accent-soft",
  unconfirmed:
    "text-sm font-medium px-[9px] py-[2px] text-text-subtle bg-overlay border border-dashed border-border-strong",
};

export interface PillProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: PillVariant;
}

export function Pill({ variant = "neutral", className, ...rest }: Readonly<PillProps>) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full whitespace-nowrap",
        VARIANT_CLASSES[variant],
        className,
      )}
      {...rest}
    />
  );
}
