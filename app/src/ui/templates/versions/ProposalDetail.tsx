"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { cx } from "@ui/atoms/cx";
import { ChangeRow } from "@ui/molecules/change-row/ChangeRow";
import { CheckIcon } from "@ui/molecules/mutation-card/icons";

import type { Proposal } from "@/lib/schemas/proposals";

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
  onApprove: () => void;
  onRequestChanges: () => void;
  onOpenDiff: () => void;
  onStageChange: () => void;
  /** Complete the merge; `picks[i]` = chosen option index per conflict. */
  onMerge: (picks: readonly number[]) => void;
  onViewRules?: () => void;
}

function ConflictPicker({
  proposal,
  onCancel,
  onMerge,
}: Readonly<Pick<ProposalDetailProps, "proposal" | "onMerge"> & { onCancel: () => void }>) {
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
        <b className="font-semibold">
          {proposal.conflicts.length} competing facts
        </b>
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
}: Readonly<
  Pick<
    ProposalDetailProps,
    "proposal" | "onApprove" | "onRequestChanges" | "onOpenDiff" | "onStageChange"
  > & { onStartMerge: () => void }
>) {
  if (proposal.status === "merged") {
    return (
      <span className="text-sm text-success">
        ✓ Merged into the draft{proposal.mergedOn === undefined ? "" : ` ${proposal.mergedOn}`}{" "}
        — see “Review &amp; publish draft” above.
      </span>
    );
  }
  if (proposal.status === "draft") {
    return (
      <>
        <Button onClick={onStageChange}>Stage a change</Button>
        <Button onClick={onRequestChanges}>Submit for review</Button>
      </>
    );
  }
  return (
    <>
      <Button onClick={onApprove}>
        <CheckIcon size={12} strokeWidth={2.4} />
        Approve
      </Button>
      <Button onClick={onRequestChanges}>Request changes</Button>
      <Button onClick={onOpenDiff}>Triple diff</Button>
      <Button onClick={onStageChange}>Stage a change</Button>
      <Button variant="gradient" size="md" className="ml-auto" onClick={onStartMerge}>
        Merge into main
      </Button>
    </>
  );
}

export function ProposalDetail({
  proposal,
  softNote = false,
  onToggleReviewed,
  onApprove,
  onRequestChanges,
  onOpenDiff,
  onStageChange,
  onMerge,
  onViewRules,
}: Readonly<ProposalDetailProps>) {
  const [merging, setMerging] = useState(false);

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
          proposal.changes.map((change) => (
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
            />
          ))
        )}
      </div>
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
