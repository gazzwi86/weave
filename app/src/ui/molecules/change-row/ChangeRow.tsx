"use client";

import { Button } from "@ui/atoms/Button";
import { Pill } from "@ui/atoms/Pill";
import { cx } from "@ui/atoms/cx";
import { ChangeTag } from "@ui/molecules/mutation-card/ChangeTag";
import type { ChangeTagVariant } from "@ui/molecules/mutation-card/ChangeTag";

/**
 * ChangeRow — the mock's `.chlog-row`: one reviewable line of a proposal's
 * changelog. Entity name, kind pill, ADD/MOD/DEL/PAGE tag, the human sentence
 * of what changed, and a mark-reviewed checkbox (disabled once merged).
 * Reviewed rows dim. Pair with `ReviewProgress` for the meter.
 *
 * `quote`/`confidence`/`status` are P5-additive (Ingest): present only on an
 * AI-derived change, they render the source passage and a confidence badge, and
 * — while `status === "pending"` — Accept/Reject buttons calling back to
 * `PATCH /api/v1/proposals/{id}/changes/{seq}`. A manual change carries none of
 * these and renders exactly as it always did.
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
  reviewed: boolean;
  onReviewedChange: (next: boolean) => void;
  /** Merged proposals freeze the checkbox. */
  disabled?: boolean;
  className?: string;
  /** Verbatim source passage — AI-derived (Ingest) changes only. */
  quote?: string;
  /** 0–1 — AI-derived changes only. */
  confidence?: number;
  /** Tri-state human review outcome — AI-derived changes only. */
  status?: ChangeReviewStatus;
  onAccept?: () => void;
  /** Rejecting requires a reason; the caller owns collecting it. */
  onReject?: () => void;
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

/** Accept/Reject buttons — rendered only while a change is pending review. */
function ReviewActions({
  onAccept,
  onReject,
}: Readonly<{ onAccept?: () => void; onReject?: () => void }>) {
  if (onAccept === undefined && onReject === undefined) return null;
  return (
    <span className="flex gap-1.5">
      {onAccept !== undefined && (
        <Button size="sm" onClick={onAccept}>
          Accept
        </Button>
      )}
      {onReject !== undefined && (
        <Button size="sm" onClick={onReject}>
          Reject
        </Button>
      )}
    </span>
  );
}

export function ChangeRow({
  entity,
  kind,
  tag,
  note,
  reviewed,
  onReviewedChange,
  disabled = false,
  className,
  quote,
  confidence,
  status,
  onAccept,
  onReject,
}: Readonly<ChangeRowProps>) {
  return (
    <div
      className={cx(
        "flex flex-wrap items-center gap-[9px] border-b border-border-soft px-2.5 py-[7px] text-md last:border-b-0",
        className,
      )}
    >
      <input
        type="checkbox"
        checked={reviewed}
        disabled={disabled}
        aria-label={`Mark ${entity} reviewed`}
        onChange={(event) => {
          onReviewedChange(event.target.checked);
        }}
        className="accent-accent"
      />
      <b className={cx("font-semibold", reviewed && "opacity-55")}>{entity}</b>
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
          reviewed && "opacity-55",
        )}
      >
        {note}
      </span>
      {confidence !== undefined && <ConfidenceBadge confidence={confidence} />}
      {status !== undefined && <ReviewStatus status={status} />}
      {status === "pending" && <ReviewActions onAccept={onAccept} onReject={onReject} />}
      {quote !== undefined && (
        <blockquote className="w-full border-l-2 border-border-strong pl-2.5 text-xs italic text-text-subtle">
          “{quote}”
        </blockquote>
      )}
    </div>
  );
}
