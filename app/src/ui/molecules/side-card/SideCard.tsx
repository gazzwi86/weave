import type { ReactNode } from "react";

import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import type { IconName } from "@ui/atoms/Icon";

/**
 * SideCard — the mock's `.side-card` titled side panel: surface card,
 * uppercase `h2` section header with optional leading icon and a right-aligned
 * actions slot (the mock's "+ New goal" ghost button).
 */
export interface SideCardProps {
  title: string;
  icon?: IconName;
  /** Right-aligned header control (e.g. a small ghost `Button`). */
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function SideCard({
  title,
  icon,
  actions,
  children,
  className,
}: Readonly<SideCardProps>) {
  return (
    <section
      className={cx("bg-surface border border-border rounded-lg p-4 mb-4", className)}
    >
      <h2 className="m-0 mb-2.5 flex items-center gap-1.5 text-sm font-semibold uppercase tracking-[.06em] text-text-subtle">
        {icon !== undefined && <Icon name={icon} size={13} />}
        {title}
        {actions !== undefined && (
          <span className="ml-auto normal-case tracking-normal font-normal">
            {actions}
          </span>
        )}
      </h2>
      {children}
    </section>
  );
}
