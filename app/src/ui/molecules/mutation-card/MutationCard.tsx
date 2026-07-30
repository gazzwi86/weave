"use client";

import type { KeyboardEvent, MouseEvent, ReactNode } from "react";

import { ConfidenceBar } from "@ui/atoms/ConfidenceBar";
import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import { cx } from "@ui/atoms/cx";

import { ChangeTag } from "./ChangeTag";
import type { ChangeTagVariant } from "./ChangeTag";
import { CheckIcon, PencilIcon } from "./icons";

/**
 * MutationCard — the mock's `.mut-card`: THE shared staged-change card of the
 * mutation grammar. Import, Assistant and Interviews all render it: a typed
 * chip, title, confidence bar, approve / reject / edit actions, an optional
 * "via X" connector chip and an optional source-evidence slot
 * (prov:wasDerivedFrom — evidence travels with the change).
 */
export type MutationType = "ADD entity" | "ADD link" | "UPDATE" | "PAGE";
export type MutationDecision = "approved" | "rejected";

const TYPE_VARIANT: Record<MutationType, ChangeTagVariant> = {
  "ADD entity": "add",
  "ADD link": "add",
  UPDATE: "mod",
  PAGE: "page",
};

const DECISION_CLASSES: Record<MutationDecision, string> = {
  approved: "border-success/45 opacity-70",
  rejected: "border-danger/40 opacity-50",
};

export interface MutationCardProps {
  type: MutationType;
  title: string;
  /** AI confidence, 0–100. */
  confidence: number;
  /** Connector that staged it (e.g. "Vanta") — renders a "via X" chip. */
  via?: string;
  /** Approve/reject state (`.mut-card.ok` / `.no`). */
  decision?: MutationDecision;
  /** Highlighted card whose evidence is showing (`.mut-card.sel`). */
  selected?: boolean;
  onSelect?: () => void;
  onApprove: () => void;
  onReject: () => void;
  onEdit: () => void;
  /** Source-evidence slot — the quoted passage that justified the change. */
  evidence?: ReactNode;
  className?: string;
}

export function MutationCard({
  type,
  title,
  confidence,
  via,
  decision,
  selected = false,
  onSelect,
  onApprove,
  onReject,
  onEdit,
  evidence,
  className,
}: Readonly<MutationCardProps>) {
  const act = (fn: () => void) => (event: MouseEvent) => {
    event.stopPropagation();
    fn();
  };
  const handleKeyDown = (event: KeyboardEvent) => {
    if (onSelect && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      onSelect();
    }
  };
  return (
    <div
      role={onSelect ? "button" : undefined}
      tabIndex={onSelect ? 0 : undefined}
      aria-pressed={onSelect ? selected : undefined}
      onClick={onSelect}
      onKeyDown={handleKeyDown}
      className={cx(
        "flex items-start gap-2.5 rounded-lg border bg-surface px-3 py-2.5 transition-[border-color,opacity] duration-150",
        onSelect && "cursor-pointer",
        selected ? "border-accent" : "border-border hover:border-border-strong",
        decision && DECISION_CLASSES[decision],
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-[7px]">
          <ChangeTag variant={TYPE_VARIANT[type]}>{type}</ChangeTag>
          <span className="text-md font-semibold">{title}</span>
          {via !== undefined && (
            <span
              title="Staged by a connector scan, not a file"
              className="inline-flex items-center gap-[5px] font-mono text-[11px] text-[#C4B5FD]"
            >
              via {via}
            </span>
          )}
        </div>
        <ConfidenceBar value={confidence} className="mt-[5px]" />
        {evidence !== undefined && <div className="mt-2">{evidence}</div>}
      </div>
      <div className="flex flex-none gap-1">
        <IconButton
          size="sm"
          aria-label="Approve"
          className="text-success"
          onClick={act(onApprove)}
        >
          <CheckIcon />
        </IconButton>
        <IconButton
          size="sm"
          aria-label="Reject"
          className="text-danger"
          onClick={act(onReject)}
        >
          <Icon name="x" size={13} strokeWidth={2.4} />
        </IconButton>
        <IconButton size="sm" aria-label="Edit" onClick={act(onEdit)}>
          <PencilIcon />
        </IconButton>
      </div>
    </div>
  );
}
