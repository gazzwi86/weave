import type { ReactNode } from "react";

import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";

/**
 * DisclosureBanner — the AI-transparency banner shown at the top of an
 * interview session (mock `.iv-disclose`): accent-tinted, sparkles glyph,
 * tells the SME they're talking to an AI and where their answers go.
 */
export interface DisclosureBannerProps {
  children: ReactNode;
  className?: string;
}

export function DisclosureBanner({
  children,
  className,
}: Readonly<DisclosureBannerProps>) {
  return (
    <div
      role="note"
      className={cx(
        "flex items-start gap-[9px] rounded-lg border border-accent/35 bg-accent-soft px-[13px] py-2.5 text-md leading-[1.55] text-text-muted [&_b]:text-text [&_strong]:text-text",
        className,
      )}
    >
      <span aria-hidden className="mt-px flex-none text-accent">
        <Icon name="sparkles" size={15} />
      </span>
      <span>{children}</span>
    </div>
  );
}
