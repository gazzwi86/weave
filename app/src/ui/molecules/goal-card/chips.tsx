import { StatusDot } from "@ui/atoms/StatusDot";

/**
 * Link chips for goals & drivers — the mock's `.conn-chip` (mono accent
 * connector label: dictates / influences / realized by) and `.echip` with a
 * kind-colored dot (the linked entity).
 */
export interface EntityRef {
  name: string;
  /** Kind/stratum color — e.g. "var(--color-stratum-data)". */
  color: string;
}

export function ConnChip({ label }: Readonly<{ label: string }>) {
  return (
    <span className="inline-flex items-center rounded-[5px] bg-accent-soft px-[7px] py-[2px] font-mono text-xs text-accent">
      {label}
    </span>
  );
}

export function EntityChip({ entity }: Readonly<{ entity: EntityRef }>) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-hover px-2 py-[3px] text-sm text-text">
      <StatusDot color={entity.color} size={7} />
      {entity.name}
    </span>
  );
}
