import type { ComponentProps } from "react";

import { cx } from "./cx";

/**
 * IconButton — the mock's `.icon-btn` (topbar bell, row actions, toasts).
 * `aria-label` is required: the only content is an icon.
 * `active` = `.icon-btn.open`; `showDot` = `.badge-dot` unread indicator.
 */
export type IconButtonSize = "lg" | "md" | "sm" | "xs";

const SIZE_CLASSES: Record<IconButtonSize, string> = {
  lg: "w-11 h-11", // 44px, topbar at the enlarged header scale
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
  onClick,
  ...rest
}: Readonly<IconButtonProps>) {
  // Same permission gate as Button (see atoms/PermissionNote.tsx): focusable and
  // announced, but inert — the handler is dropped, not merely styled away.
  const isGated = rest["aria-disabled"] === true || rest["aria-disabled"] === "true";
  return (
    <button
      type={type}
      onClick={isGated ? undefined : onClick}
      className={cx(
        "relative inline-flex items-center justify-center rounded-md border-none",
        "transition-colors duration-150",
        isGated ? "cursor-not-allowed bg-surface text-text-subtle" : "cursor-pointer",
        !isGated &&
          (active
            ? "bg-accent-soft text-accent"
            : "bg-transparent text-text-muted hover:bg-hover hover:text-text"),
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
