import type { InputHTMLAttributes } from "react";

import { cx } from "./cx";

/**
 * SearchInput — the mock's `.search-input` (filter bars): 32px raised box,
 * leading search icon, accent focus ring.
 */
export interface SearchInputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Accessible name for the searchbox. */
  "aria-label"?: string;
  /** Width of the box; the mock uses a fixed 240px in filter bars. */
  className?: string;
}

export function SearchInput({
  className,
  "aria-label": ariaLabel = "Search",
  ...rest
}: Readonly<SearchInputProps>) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-[7px] h-8 w-60 px-2.5 bg-raised border border-border-strong rounded-md text-text-subtle",
        "transition-[border-color,box-shadow] duration-150",
        "focus-within:border-accent focus-within:shadow-[0_0_0_3px_rgb(34_211_238/0.12)]",
        className,
      )}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden
        className="shrink-0"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m21 21-4.3-4.3" />
      </svg>
      <input
        type="search"
        aria-label={ariaLabel}
        className="flex-1 min-w-0 bg-transparent border-none outline-none text-text text-md placeholder:text-text-subtle"
        {...rest}
      />
    </span>
  );
}
