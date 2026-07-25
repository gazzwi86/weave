"use client";

import type { ReactNode } from "react";

import { KChip } from "@ui/atoms/KChip";
import { SearchInput } from "@ui/atoms/SearchInput";

/**
 * FilterBar — the mock's `.filter-bar` list-page strip: 240px search box,
 * a wrap of `KChip` facet chips, then a `.spacer` and trailing content
 * (sort hints, extra controls). Fully controlled — chip active/dimmed state
 * is the caller's call, matching the mock's per-screen facet logic.
 */
export interface FilterBarChip {
  id: string;
  label: string;
  /** `.kchip.on` — accent outline. */
  active?: boolean;
  /** `.kchip.off` — faded "filtered out". */
  dimmed?: boolean;
  /** Leading dot, e.g. `var(--color-stratum-data)`. */
  dotColor?: string;
  count?: number;
}

export interface FilterBarProps {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  /** Accessible name for the search box (defaults to "Search"). */
  searchLabel?: string;
  chips?: readonly FilterBarChip[];
  onChipToggle?: (id: string) => void;
  /** Trailing content, pushed right by the spacer. */
  children?: ReactNode;
}

export function FilterBar({
  searchValue,
  onSearchChange,
  searchPlaceholder,
  searchLabel,
  chips,
  onChipToggle,
  children,
}: Readonly<FilterBarProps>) {
  return (
    <div className="flex items-center gap-2.5 flex-wrap mb-4">
      <SearchInput
        value={searchValue}
        onChange={(event) => {
          onSearchChange(event.target.value);
        }}
        placeholder={searchPlaceholder}
        aria-label={searchLabel}
      />
      {chips !== undefined && chips.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {chips.map((chip) => (
            <KChip
              key={chip.id}
              label={chip.label}
              active={chip.active}
              dimmed={chip.dimmed}
              dotColor={chip.dotColor}
              count={chip.count}
              onClick={() => onChipToggle?.(chip.id)}
            />
          ))}
        </div>
      )}
      <span className="flex-1" />
      {children}
    </div>
  );
}
