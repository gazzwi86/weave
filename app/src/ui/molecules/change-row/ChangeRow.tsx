"use client";

import { useId } from "react";

import { Button } from "@ui/atoms/Button";
import { Pill } from "@ui/atoms/Pill";
import { cx } from "@ui/atoms/cx";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";
import { ChangeTag } from "@ui/molecules/mutation-card/ChangeTag";
import type { ChangeTagVariant } from "@ui/molecules/mutation-card/ChangeTag";

/**
 * ChangeRow — the mock's `.chlog-row`: one reviewable line of a proposal's
 * changelog. Entity name, kind pill, ADD/MOD/DEL/PAGE tag, the human sentence
 * of what changed, and the review outcome. Decided rows dim. Pair with
 * `ReviewProgress` for the meter.
 *
 * THE MARK-REVIEWED CHECKBOX IS GONE (2026-07-31). It was session-local state with
 * no route behind it, sitting next to Accept/Reject — two review controls, one of
 * which did nothing. `status` is the review: pending shows the buttons, accepted and
 * rejected show what was decided, and `PATCH /api/v1/proposals/{id}/changes/{seq}`
 * persists it.
 *
 * `quote`/`confidence` stay Ingest-only: present on an AI-derived change, they render
 * the source passage and a confidence badge. A manual change carries neither.
 */
export type ChangeRowTag = "ADD" | "MOD" | "DEL" | "PAGE";
export type ChangeReviewStatus = "pending" | "accepted" | "rejected";

const TAG_VARIANT: Record<ChangeRowTag, ChangeTagVariant> = {
  ADD: "add",
  MOD: "mod",
  DEL: "del",
  PAGE: "page",
};

/** High ≥0.8, Medium ≥0.5, else Low — the confidence-band thresholds .SPEC.md sets. */
function confidenceBand(confidence: number): { label: string; className: string } {
  if (confidence >= 0.8)
    return { label: "High", className: "text-success bg-success/12" };
  if (confidence >= 0.5) return { label: "Medium", className: "text-warn bg-warn/12" };
  return { label: "Low", className: "text-danger bg-danger/12" };
}

export interface ChangeRowProps {
  /** Entity (or wiki page) the change touches. */
  entity: string;
  /** Its kind — e.g. "Dimension", "Task". */
  kind: string;
  tag: ChangeRowTag;
  /** Human sentence of what changed. */
  note: string;
  className?: string;
  /** Verbatim source passage — AI-derived (Ingest) changes only. */
  quote?: string;
  /** 0–1 — AI-derived changes only. */
  confidence?: number;
  /** Tri-state human review outcome. */
  status?: ChangeReviewStatus;
  onAccept?: () => void;
  /** Rejecting requires a reason; the caller owns collecting it. */
  onReject?: () => void;
  /**
   * Set when the caller lacks `graph:merge` — Accept/Reject render visible but
   * `aria-disabled`, with this reason surfaced via `PermissionNote`, instead of
   * being hidden. A contributor must see review is a Steward's call, not have
   * the buttons vanish as if there were nothing to decide.
   */
  reviewGate?: string;
}

/** Confidence badge — only ever present on an AI-derived (Ingest) change. */
function ConfidenceBadge({ confidence }: Readonly<{ confidence: number }>) {
  const band = confidenceBand(confidence);
  return (
    <Pill className={band.className} title={`Confidence ${confidence.toFixed(2)}`}>
      {band.label}
    </Pill>
  );
}

/** Tri-state review outcome label — pending/accepted/rejected, Ingest-only. */
function ReviewStatus({ status }: Readonly<{ status: ChangeReviewStatus }>) {
  return (
    <span
      className={cx(
        "text-xs font-medium",
        status === "accepted" && "text-success",
        status === "rejected" && "text-danger",
        status === "pending" && "text-text-subtle",
      )}
    >
      {status}
    </span>
  );
}

/**
 * Accept/Reject — rendered while a change is pending review. `reviewGate` set
 * means the caller lacks `graph:merge`: buttons stay visible but
 * `aria-disabled`, with the reason surfaced beside them, rather than gone.
 */
function ReviewActions({
  onAccept,
  onReject,
  reviewGate,
  noteId,
}: Readonly<{
  onAccept?: () => void;
  onReject?: () => void;
  reviewGate?: string;
  noteId: string;
}>) {
  if (onAccept === undefined && onReject === undefined) return null;
  return (
    <span className="flex items-center gap-1.5">
      <span className="flex gap-1.5">
        {onAccept !== undefined && (
          <Button size="sm" onClick={onAccept} {...gated(reviewGate, noteId)}>
            Accept
          </Button>
        )}
        {onReject !== undefined && (
          <Button size="sm" onClick={onReject} {...gated(reviewGate, noteId)}>
            Reject
          </Button>
        )}
      </span>
      <PermissionNote id={noteId} reason={reviewGate} />
    </span>
  );
}

export function ChangeRow({
  entity,
  kind,
  tag,
  note,
  className,
  quote,
  confidence,
  status,
  onAccept,
  onReject,
  reviewGate,
}: Readonly<ChangeRowProps>) {
  const decided = status === "accepted" || status === "rejected";
  const reviewGateNoteId = useId();
  return (
    <div
      className={cx(
        "flex flex-wrap items-center gap-[9px] border-b border-border-soft px-2.5 py-[7px] text-md last:border-b-0",
        className,
      )}
    >
      <b className={cx("font-semibold", decided && "opacity-55")}>{entity}</b>
      <Pill>{kind}</Pill>
      <ChangeTag
        variant={TAG_VARIANT[tag]}
        title={
          tag === "PAGE"
            ? "Wiki page edits ride the same proposal as model changes"
            : undefined
        }
      >
        {tag}
      </ChangeTag>
      <span
        className={cx(
          "min-w-[140px] flex-1 text-sm text-text-muted",
          decided && "opacity-55",
        )}
      >
        {note}
      </span>
      {confidence !== undefined && <ConfidenceBadge confidence={confidence} />}
      {status !== undefined && <ReviewStatus status={status} />}
      {status === "pending" && (
        <ReviewActions
          onAccept={onAccept}
          onReject={onReject}
          reviewGate={reviewGate}
          noteId={reviewGateNoteId}
        />
      )}
      {quote !== undefined && (
        <blockquote className="w-full border-l-2 border-border-strong pl-2.5 text-xs italic text-text-subtle">
          “{quote}”
        </blockquote>
      )}
    </div>
  );
}
