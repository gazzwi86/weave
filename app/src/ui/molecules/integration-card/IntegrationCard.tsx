"use client";

import { Button } from "@ui/atoms/Button";
import { StatusDot } from "@ui/atoms/StatusDot";
import { cx } from "@ui/atoms/cx";
import { readableOn } from "@ui/atoms/readableOn";

/**
 * IntegrationCard — the mock's `.intg-card` (Settings → Integrations): brand
 * monogram, name, category tag, description, status line and one action —
 * Manage (connected) / Reconnect (error, primary) / Connect (available).
 */
export type IntegrationStatus = "connected" | "available" | "error";

const ACTION_LABEL: Record<IntegrationStatus, string> = {
  connected: "Manage",
  available: "Connect",
  error: "Reconnect",
};

export interface IntegrationCardProps {
  name: string;
  /** Uppercase category tag — e.g. "POS", "Warehouse". */
  category: string;
  /** Two-letter brand monogram — e.g. "Sq". */
  monogram: string;
  /** Brand color behind the monogram. */
  color: string;
  description?: string;
  status: IntegrationStatus;
  /** Connected only — e.g. "12 min ago". */
  lastSync?: string;
  /** Manage / Reconnect / Connect, depending on status. */
  onAction: () => void;
  className?: string;
}

function StatusLine({
  status,
  lastSync,
}: Readonly<Pick<IntegrationCardProps, "status" | "lastSync">>) {
  if (status === "connected")
    return (
      <>
        <StatusDot color="var(--color-success)" size={7} />
        Connected{lastSync === undefined ? "" : ` · last sync ${lastSync}`}
      </>
    );
  if (status === "error")
    return (
      <>
        <StatusDot color="var(--color-warn)" size={7} />
        <span className="font-semibold text-warn">Auth expired</span>
      </>
    );
  return (
    <>
      <StatusDot color="var(--color-text-subtle)" size={7} />
      Available
    </>
  );
}

export function IntegrationCard({
  name,
  category,
  monogram,
  color,
  description,
  status,
  lastSync,
  onAction,
  className,
}: Readonly<IntegrationCardProps>) {
  return (
    <div
      className={cx(
        "flex flex-col gap-[9px] rounded-lg border bg-surface p-3.5 transition-[border-color] duration-150",
        status === "error"
          ? "border-warn/50"
          : "border-border hover:border-border-strong",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden
          className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[9px] text-md font-bold"
          style={{ background: color, color: readableOn(color) }}
        >
          {monogram}
        </span>
        <span className="truncate text-[14px] font-semibold">{name}</span>
        <span className="ml-auto flex-none rounded-[5px] bg-overlay px-1.5 py-[2px] text-2xs font-bold tracking-[0.06em] text-text-muted uppercase">
          {category}
        </span>
      </div>
      {description !== undefined && (
        <div className="-mt-[3px] text-sm text-text-muted">{description}</div>
      )}
      <div className="flex min-h-[18px] items-center gap-1.5 text-sm text-text-muted">
        <StatusLine status={status} lastSync={lastSync} />
      </div>
      <div className="mt-auto flex">
        <Button
          variant={status === "error" ? "gradient" : "ghost"}
          className="flex-1"
          onClick={onAction}
        >
          {ACTION_LABEL[status]}
        </Button>
      </div>
    </div>
  );
}
