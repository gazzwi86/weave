"use client";

import { IconButton } from "@ui/atoms/IconButton";
import { cx } from "@ui/atoms/cx";
import { PencilIcon, TrashIcon } from "@ui/molecules/mutation-card/icons";

import { EntityChip } from "./chips";
import type { EntityRef } from "./chips";

/**
 * GoalCard — the mock's `.goal-row` (Goals & drivers): a measurable goal with
 * its driver/entity link chips. Edit and delete IconButtons are ALWAYS visible
 * (user directive — the hover-only version wasn't discoverable).
 */
export interface GoalCardProps {
  name: string;
  /** How it's measured — e.g. "active members in the loyalty ledger ≥ 5,000". */
  measure?: string;
  /** Linked driver + entities, kind-colored. */
  links: readonly EntityRef[];
  onEdit: () => void;
  onDelete: () => void;
  className?: string;
}

export function GoalCard({
  name,
  measure,
  links,
  onEdit,
  onDelete,
  className,
}: Readonly<GoalCardProps>) {
  return (
    <div className={cx("border-b border-border-soft py-2 last:border-b-0", className)}>
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 text-[14px] font-semibold">
          {name}
          {measure !== undefined && (
            <span className="mt-px block text-[12px] font-normal text-text-subtle">
              {measure}
            </span>
          )}
        </span>
        <span className="flex flex-none gap-1">
          <IconButton size="xs" aria-label={`Edit goal ${name}`} onClick={onEdit}>
            <PencilIcon size={12} />
          </IconButton>
          <IconButton size="xs" aria-label={`Delete goal ${name}`} onClick={onDelete}>
            <TrashIcon size={12} />
          </IconButton>
        </span>
      </div>
      {links.length > 0 && (
        <div className="mt-[7px] flex flex-wrap gap-1.5">
          {links.map((link) => (
            <EntityChip key={link.name} entity={link} />
          ))}
        </div>
      )}
    </div>
  );
}
