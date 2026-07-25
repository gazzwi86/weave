import type { ReactNode } from "react";

import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import type { IconName } from "@ui/atoms/Icon";

/**
 * EmptyState — the mock's `.cp-empty` pattern: centered accent icon, bold
 * one-line title, muted explanation, optional action underneath. Used inside
 * empty panels, empty table bodies (via `DataTable`'s `empty` slot), etc.
 */
export interface EmptyStateProps {
  icon?: IconName;
  title?: string;
  /** The muted explanation body. */
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: Readonly<EmptyStateProps>) {
  return (
    <div
      className={cx(
        "m-auto max-w-[420px] px-5 py-6 text-center text-md leading-[1.6] text-text-muted",
        className,
      )}
    >
      {icon !== undefined && (
        <span className="inline-flex text-accent">
          <Icon name={icon} size={22} strokeWidth={1.6} />
        </span>
      )}
      {title !== undefined && (
        <b className="block text-text mt-2.5 mb-1.5">{title}</b>
      )}
      <div>{children}</div>
      {action !== undefined && <div className="mt-3">{action}</div>}
    </div>
  );
}
