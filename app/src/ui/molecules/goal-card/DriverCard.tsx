"use client";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import { Pill } from "@ui/atoms/Pill";
import { cx } from "@ui/atoms/cx";
import { PencilIcon, TrashIcon } from "@ui/molecules/mutation-card/icons";

import { ConnChip, EntityChip } from "./chips";
import type { EntityRef } from "./chips";

/**
 * DriverCard — the mock's `.driver-card`: a company-level driver/constraint
 * with its typed link groups (dictates / influences / realized by — the actual
 * edges in the graph). Edit and delete IconButtons are ALWAYS visible (user
 * directive).
 */
export interface DriverLinkGroup {
  /** Typed connector label — "dictates", "influences", "realized by". */
  connector: string;
  entities: readonly EntityRef[];
}

export interface DriverCardProps {
  name: string;
  description?: string;
  /** Card badge — a rule imposed on you vs an ambition you chose. */
  kind: "Driver" | "Constraint";
  linkGroups: readonly DriverLinkGroup[];
  /** Mono footer — e.g. "bellbird:constraint/pci-dss-compliance". */
  iri?: string;
  steward?: string;
  /** "View on canvas". */
  onView?: () => void;
  onEdit: () => void;
  onDelete: () => void;
  className?: string;
}

export function DriverCard({
  name,
  description,
  kind,
  linkGroups,
  iri,
  steward,
  onView,
  onEdit,
  onDelete,
  className,
}: Readonly<DriverCardProps>) {
  return (
    <div className={cx("rounded-lg border border-border bg-surface p-4", className)}>
      <div className="mb-1.5 flex items-center gap-2.5">
        <span
          aria-hidden
          className="flex h-[22px] w-[22px] flex-none items-center justify-center rounded-[7px] bg-stratum-generics/20 text-stratum-generics"
        >
          <Icon name="shield" size={12} strokeWidth={2} />
        </span>
        <span className="text-[14.5px] font-semibold">{name}</span>
        <Pill>{kind}</Pill>
        <span className="ml-auto flex flex-none items-center gap-1">
          {onView && <Button onClick={onView}>View on canvas</Button>}
          <IconButton size="sm" aria-label={`Edit ${name}`} onClick={onEdit}>
            <PencilIcon />
          </IconButton>
          <IconButton size="sm" aria-label={`Delete ${name}`} onClick={onDelete}>
            <TrashIcon />
          </IconButton>
        </span>
      </div>
      {description !== undefined && (
        <p className="mb-2.5 text-md leading-relaxed text-text-muted">{description}</p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {linkGroups.map((group) => (
          <span
            key={group.connector}
            className="flex basis-full flex-wrap items-center gap-1.5"
          >
            <ConnChip label={group.connector} />
            {group.entities.map((entity) => (
              <EntityChip key={entity.name} entity={entity} />
            ))}
          </span>
        ))}
      </div>
      {(iri !== undefined || steward !== undefined) && (
        <span className="mt-2.5 inline-flex items-center gap-[5px] font-mono text-[12px] text-text-subtle">
          {[iri, steward === undefined ? undefined : `steward ${steward}`]
            .filter((part) => part !== undefined)
            .join(" · ")}
        </span>
      )}
    </div>
  );
}
