import { useId } from "react";
import type { ReactNode } from "react";

import { cx } from "./cx";

/**
 * Tooltip — the mock's `.qtip` "?" info pattern (data-qt tips): a 16px round
 * "?" button that reveals a glass popover on hover/focus with a titled
 * explanation and an optional "how it works" footer.
 * CSS-driven show/hide, exactly like the mock (no Escape-to-dismiss).
 */
export interface TooltipProps {
  /** Popover heading (accent-dot title). */
  title: string;
  /** Popover body text. */
  children: ReactNode;
  /** Optional muted footer (`.how`) — mechanics/fine print. */
  how?: string;
  /** Open upward (`.qtip-pop.up`). */
  up?: boolean;
  /** Right-align the popover (`.qtip-pop.left`) for edge-of-screen use. */
  alignRight?: boolean;
}

export function Tooltip({
  title,
  children,
  how,
  up = false,
  alignRight = false,
}: Readonly<TooltipProps>) {
  const id = useId();
  return (
    <span className="group relative inline-flex align-middle">
      <button
        type="button"
        aria-label={`What is this? ${title}`}
        aria-describedby={id}
        className={cx(
          "w-4 h-4 rounded-full border border-border-strong bg-raised text-text-subtle",
          "text-[11px] font-bold leading-none inline-flex items-center justify-center p-0 cursor-help",
          "transition-colors duration-150",
          "group-hover:text-accent group-hover:border-accent group-hover:bg-accent-soft",
          "focus-visible:text-accent focus-visible:border-accent focus-visible:bg-accent-soft focus-visible:outline-none",
        )}
      >
        ?
      </button>
      <span
        role="tooltip"
        id={id}
        className={cx(
          "glass absolute w-[300px] z-[150] px-3.5 py-3 text-left whitespace-normal cursor-default",
          "hidden group-hover:block group-focus-within:block",
          up ? "bottom-[calc(100%+9px)]" : "top-[calc(100%+9px)]",
          alignRight ? "right-[-10px]" : "left-1/2 -translate-x-1/2",
        )}
      >
        <span className="mb-[5px] text-md font-semibold text-text flex items-center gap-1.5">
          <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
          {title}
        </span>
        <span className="block text-md leading-[1.55] text-text-muted">{children}</span>
        {how !== undefined && (
          <span className="block mt-2 pt-2 border-t border-border-soft text-[12px] leading-normal text-text-subtle">
            {how}
          </span>
        )}
      </span>
    </span>
  );
}
