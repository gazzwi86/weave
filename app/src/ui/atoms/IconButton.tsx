import type { ComponentProps } from "react";

import { cx } from "./cx";

/**
 * IconButton — the mock's `.icon-btn` (topbar bell, row actions, toasts).
 * `aria-label` is required: the only content is an icon.
 * `active` = `.icon-btn.open`; `showDot` = `.badge-dot` unread indicator.
 */
export type IconButtonSize = "md" | "sm" | "xs";

const SIZE_CLASSES: Record<IconButtonSize, string> = {
  md: "w-8 h-8", // 32px topbar
  sm: "w-[26px] h-[26px]", // row actions
  xs: "w-6 h-6", // toasts
};

export interface IconButtonProps extends ComponentProps<"button"> {
  "aria-label": string;
  size?: IconButtonSize;
  /** Held-open state (`.icon-btn.open`) — accent tint. */
  active?: boolean;
  /** Unread badge dot (`.badge-dot`), pulsing danger. */
  showDot?: boolean;
}

export function IconButton({
  size = "md",
  active = false,
  showDot = false,
  className,
  type = "button",
  children,
  ...rest
}: Readonly<IconButtonProps>) {
  return (
    <button
      type={type}
      className={cx(
        "relative inline-flex items-center justify-center rounded-md border-none cursor-pointer",
        "transition-colors duration-150",
        active
          ? "bg-accent-soft text-accent"
          : "bg-transparent text-text-muted hover:bg-hover hover:text-text",
        "disabled:opacity-50 disabled:cursor-not-allowed",
        SIZE_CLASSES[size],
        className,
      )}
      {...rest}
    >
      {children}
      {showDot && (
        <span
          aria-hidden
          className="absolute top-[5px] right-1.5 w-[7px] h-[7px] rounded-full bg-danger border-[1.5px] border-bg animate-pulse"
        />
      )}
    </button>
  );
}
