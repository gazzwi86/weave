"use client";

import { useId, useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { PermissionNote, gated } from "@ui/atoms/PermissionNote";

import type { Gates } from "../permissions";
import { cx } from "@ui/atoms/cx";
import { ChangeRow } from "@ui/molecules/change-row/ChangeRow";
import { CheckIcon } from "@ui/molecules/mutation-card/icons";

import type { MergeBlocker, Proposal } from "@/lib/schemas/proposals";

import { RejectReasonModal } from "./RejectReasonModal";

/**
 * ProposalDetail — the expanded `.prop-detail` panel inside a ProposalCard:
 * intent (prov:hadPlan), the per-entity ChangeRow changelog, status actions,
 * and the merge flow (Q2=C): hard clashes resolved via per-conflict picker
 * cards, soft issues becoming Warnings on the merged draft.
 */
export interface ProposalDetailProps {
  proposal: Proposal;
  /** Merged this session — shows the soft-issue warning line. */
  softNote?: boolean;
  onToggleReviewed: (entity: string, reviewed: boolean) => void;
  /**
   * Human review of ONE AI-derived change (P5 Ingest) — `seq` is its index in
   * `proposal.changes`, matching `PATCH /api/v1/proposals/{id}/changes/{seq}`.
   * Omitted (undefined) when a caller has not wired review yet — ChangeRow simply
   * renders no Accept/Reject buttons, same as before this prop existed.
   */
  onReviewChange?: (
    seq: number,
    status: "accepted" | "rejected",
    reviewNote?: string,
  ) => void;
  onApprove: () => void;
  onRequestChanges: () => void;
  onOpenDiff: () => void;
  onStageChange: () => void;
  /**
   * Complete the merge; `picks[i]` = chosen option index per conflict (local
   * interaction state only — there is no endpoint to persist a pick, so the
   * server re-evaluates the merge itself; see `POST .../merge`'s own docblock).
   */
  onMerge: (picks: readonly number[]) => void;
  onViewRules?: () => void;
  /**
   * The SHACL violations that refused the LAST merge attempt on this proposal —
   * a normal outcome, named here rather than surfaced as an error toast.
   * `merged: true` (or no attempt yet) is `undefined`.
   */
  blocking?: readonly MergeBlocker[];
  /** Reasons the signed-in role may not stage or merge; `{}` = it may. */
  gates?: Gates;
}

function ConflictPicker({
  proposal,
  onCancel,
  onMerge,
}: Readonly<
  Pick<ProposalDetailProps, "proposal" | "onMerge"> & { onCancel: () => void }
>) {
  const [picks, setPicks] = useState<readonly (number | null)[]>(
    proposal.conflicts.map((c) => c.pick),
  );
  const resolved = picks.filter((p) => p !== null).length;
  const allResolved = resolved === proposal.conflicts.length;
  const pick = (ci: number, oi: number) => {
    setPicks((cur) => cur.map((p, i) => (i === ci ? oi : p)));
  };
  return (
    <div>
      <div className="mb-2.5 flex items-center gap-2 text-md">
        <span aria-hidden className="text-warn">
          <Icon name="shield" size={14} />
        </span>
        <b className="font-semibold">{proposal.conflicts.length} competing facts</b>
        <span className="text-text-muted">
          — the merge is a clean union except these; pick which value wins.
        </span>
      </div>
      {proposal.conflicts.map((conflict, ci) => {
        const picked = picks[ci];
        return (
          <div
            key={conflict.question}
            className={cx(
              "mb-2.5 rounded-lg border px-3.5 py-3",
              picked === null ? "border-warn/45 bg-warn/6" : "border-border bg-surface",
            )}
          >
            <div className="mb-2 text-md text-text">
              {picked !== null && "✓ "}
              {conflict.question} <b className="font-semibold">Keep:</b>
            </div>
            <div className="flex flex-wrap gap-2">
              {conflict.options.map((option, oi) => (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={picked === oi}
                  onClick={() => {
                    pick(ci, oi);
                  }}
                  className={cx(
                    "flex min-w-[180px] flex-1 cursor-pointer flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left transition-colors duration-150",
                    picked === oi
                      ? "border-accent bg-accent-soft"
                      : "border-border-strong bg-raised hover:border-accent",
                  )}
                >
                  <b className="text-md font-semibold text-text">{option.label}</b>
                  <span className="font-mono text-2xs text-text-subtle">
                    {option.source}
                  </span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <div className="flex items-center gap-2">
        <span className="text-sm text-text-subtle">
          {resolved}/{proposal.conflicts.length} resolved
        </span>
        <Button variant="line" size="md" className="ml-auto" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant="gradient"
          size="md"
          disabled={!allResolved}
          onClick={() => {
            onMerge(picks.filter((p): p is number => p !== null));
          }}
        >
          Complete merge
        </Button>
      </div>
    </div>
  );
}

function Actions({
  proposal,
  onApprove,
  onRequestChanges,
  onOpenDiff,
  onStageChange,
  onStartMerge,
  gates = {},
}: Readonly<
  Pick<
    ProposalDetailProps,
    | "proposal"
    | "onApprove"
    | "onRequestChanges"
    | "onOpenDiff"
    | "onStageChange"
    | "gates"
  > & { onStartMerge: () => void }
>) {
  // One id pair per rendered proposal — several proposals expand at once, and a
  // literal id would make `aria-describedby` point at the first card's note.
  const base = useId();
  const stageNote = `${base}-stage`;
  const mergeNote = `${base}-merge`;

  if (proposal.status === "merged") {
    return (
      <span className="text-sm text-success">
        ✓ Merged into the draft
        {proposal.mergedOn === undefined ? "" : ` ${proposal.mergedOn}`} — see “Review
        &amp; publish draft” above.
      </span>
    );
  }
  if (proposal.status === "draft") {
    return (
      <>
        <Button {...gated(gates.stage, stageNote)} onClick={onStageChange}>
          Stage a change
        </Button>
        <Button {...gated(gates.stage, stageNote)} onClick={onRequestChanges}>
          Submit for review
        </Button>
        <PermissionNote id={stageNote} reason={gates.stage} className="w-full" />
      </>
    );
  }
  return (
    <>
      <Button {...gated(gates.stage, stageNote)} onClick={onApprove}>
        <CheckIcon size={12} strokeWidth={2.4} />
        Approve
      </Button>
      <Button {...gated(gates.stage, stageNote)} onClick={onRequestChanges}>
        Request changes
      </Button>
      {/* Triple diff is a READ — every role has it, so it is never gated. */}
      <Button onClick={onOpenDiff}>Triple diff</Button>
      <Button {...gated(gates.stage, stageNote)} onClick={onStageChange}>
        Stage a change
      </Button>
      <Button
        variant="gradient"
        size="md"
        className="ml-auto"
        {...gated(gates.merge, mergeNote)}
        onClick={onStartMerge}
      >
        Merge into main
      </Button>
      <PermissionNote id={stageNote} reason={gates.stage} className="w-full" />
      <PermissionNote id={mergeNote} reason={gates.merge} className="w-full" />
    </>
  );
}

export function ProposalDetail({
  proposal,
  softNote = false,
  onToggleReviewed,
  onReviewChange,
  onApprove,
  onRequestChanges,
  onOpenDiff,
  onStageChange,
  onMerge,
  onViewRules,
  blocking,
  gates,
}: Readonly<ProposalDetailProps>) {
  const [merging, setMerging] = useState(false);
  const [rejecting, setRejecting] = useState<{ seq: number; subject: string } | null>(
    null,
  );

  return (
    <div className="border-t border-border-soft px-[15px] py-3.5">
      <p className="m-0 mb-2.5 text-sm text-text-muted">
        {proposal.intent}{" "}
        <span className="font-mono text-2xs text-text-subtle">· prov:hadPlan</span>
      </p>
      <div className="mb-3 overflow-hidden rounded-lg border border-border-soft">
        {proposal.changes.length === 0 ? (
          <div className="px-3.5 py-[22px] text-center text-sm text-text-subtle">
            No changes yet — edits made while viewing this proposal land here as
            reviewable ADD / MOD / DEL / PAGE items.
          </div>
        ) : (
          proposal.changes.map((change, seq) => (
            <ChangeRow
              key={`${change.entity}:${change.tag}`}
              entity={change.entity}
              kind={change.kind}
              tag={change.tag}
              note={change.note}
              reviewed={change.reviewed}
              disabled={proposal.status === "merged"}
              onReviewedChange={(next) => {
                onToggleReviewed(change.entity, next);
              }}
              quote={change.quote}
              confidence={change.confidence}
              status={change.status}
              onAccept={
                onReviewChange === undefined
                  ? undefined
                  : () => {
                      onReviewChange(seq, "accepted");
                    }
              }
              onReject={
                onReviewChange === undefined
                  ? undefined
                  : () => {
                      setRejecting({
                        seq,
                        subject: `${change.entity} — ${change.note}`,
                      });
                    }
              }
            />
          ))
        )}
      </div>
      <RejectReasonModal
        open={rejecting !== null}
        subject={rejecting?.subject ?? ""}
        onClose={() => {
          setRejecting(null);
        }}
        onConfirm={(reason) => {
          if (rejecting !== null) onReviewChange?.(rejecting.seq, "rejected", reason);
        }}
      />
      {softNote && (
        <div className="mb-2.5 flex items-center gap-2 text-sm text-warn">
          <span aria-hidden>
            <Icon name="shield" size={13} />
          </span>
          1 soft issue became a Warning on the merged draft —{" "}
          <button
            type="button"
            className="cursor-pointer text-accent underline-offset-2 hover:underline"
            onClick={onViewRules}
          >
            view in Rules
          </button>
          .
        </div>
      )}
      {blocking !== undefined && blocking.length > 0 && (
        <div
          role="status"
          className="mb-2.5 rounded-lg border border-danger/45 bg-danger/6 px-3.5 py-3"
        >
          <div className="mb-1.5 flex items-center gap-2 text-md text-danger">
            <span aria-hidden>
              <Icon name="shield" size={13} />
            </span>
            <b className="font-semibold">
              Merge refused — {blocking.length} rule{blocking.length === 1 ? "" : "s"}{" "}
              would break
            </b>
          </div>
          <ul className="m-0 list-none space-y-1 pl-0 text-sm text-text-muted">
            {blocking.map((b) => (
              <li key={`${b.focusNode}:${b.sourceShape}:${b.resultPath}`}>
                {b.resultMessage}{" "}
                <span className="font-mono text-2xs text-text-subtle">
                  ({b.sourceShape})
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {merging ? (
        <ConflictPicker
          proposal={proposal}
          onCancel={() => {
            setMerging(false);
          }}
          onMerge={(picks) => {
            setMerging(false);
            onMerge(picks);
          }}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Actions
            proposal={proposal}
            onApprove={onApprove}
            onRequestChanges={onRequestChanges}
            onOpenDiff={onOpenDiff}
            onStageChange={onStageChange}
            gates={gates}
            onStartMerge={() => {
              if (proposal.conflicts.length === 0) onMerge([]);
              else setMerging(true);
            }}
          />
        </div>
      )}
    </div>
  );
}
