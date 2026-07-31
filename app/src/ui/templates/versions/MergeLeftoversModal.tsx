"use client";

import { useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";

import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";
import { useModalDialog } from "@ui/organisms/feedback/useModalDialog";
import "@ui/organisms/feedback/motion.css";

/**
 * MergeLeftoversModal — the pre-merge warning (2026-07-31).
 *
 * A merge takes ONLY the accepted changes, so before it runs the reviewer has to be
 * told what is being left behind and say what happens to it. Nothing is silently
 * dropped: the default for every listed change is CARRY, to an auto-created
 * "«name» — follow-up" proposal, and the only other choice is to reject it outright
 * with no reason attached — which is why this is not `RejectReasonModal`. A rejection
 * a reviewer wants to explain goes through the Reject button on the row, before ever
 * reaching here.
 *
 * The seqs the caller gets back are exactly the ones ticked "reject"; everything else
 * in `changes` is the carry set, derived server-side from the same rule
 * (`store/merge.ts` `disposition`) rather than re-listed here.
 */
export interface LeftoverChange {
  /** Index in `proposal.changes` — `PATCH .../changes/{seq}`'s own seq. */
  seq: number;
  entity: string;
  note: string;
  status?: "pending" | "accepted" | "rejected";
}

export interface MergeLeftoversModalProps {
  open: boolean;
  proposalName: string;
  changes: readonly LeftoverChange[];
  onConfirm: (reject: readonly number[]) => void;
  onClose: () => void;
}

const CANCEL_BTN =
  "rounded-[7px] border border-border-strong bg-hover px-3.5 py-2 text-md font-semibold text-text transition-colors hover:border-accent";

export function MergeLeftoversModal({
  open,
  proposalName,
  changes,
  onConfirm,
  onClose,
}: Readonly<MergeLeftoversModalProps>) {
  const ref = useModalDialog(open);
  const [reject, setReject] = useState<readonly number[]>([]);

  const close = () => {
    setReject([]);
    onClose();
  };

  const toggle = (seq: number) => {
    setReject((cur) =>
      cur.includes(seq) ? cur.filter((s) => s !== seq) : [...cur, seq],
    );
  };

  const carried = changes.length - reject.length;
  const followUp = `${proposalName} — follow-up`;

  return (
    <dialog
      ref={ref}
      onClose={() => {
        if (open) close();
      }}
      onClick={(event: MouseEvent<HTMLDialogElement>) => {
        if (event.target === event.currentTarget) close();
      }}
      onKeyDown={(event: KeyboardEvent<HTMLDialogElement>) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
      }}
      aria-label={`Merge ${proposalName}: unreviewed changes`}
      className="glass m-auto w-[540px] max-w-[calc(100%-40px)] p-[20px_22px] text-text backdrop:bg-[rgb(6_10_18/0.6)] backdrop:backdrop-blur-[2px] open:animate-[pop-in_.18s_var(--ease-out)] motion-reduce:animate-none"
    >
      <h2 className="mb-2 text-[16px] font-semibold">
        {changes.length} change{changes.length === 1 ? "" : "s"} will not be merged
      </h2>
      <p className="mb-3 text-md leading-[1.55] text-text-muted">
        Merging &ldquo;{proposalName}&rdquo; takes the accepted changes only. These were
        never accepted, so they move to a new proposal &mdash;{" "}
        <b className="font-semibold text-text">{followUp}</b> &mdash; unless you reject
        them here. Rejecting from this screen records no reason.
      </p>
      <div className="mb-4 max-h-[280px] overflow-y-auto rounded-lg border border-border-soft">
        {changes.map((change) => {
          const rejected = reject.includes(change.seq);
          return (
            <div
              key={change.seq}
              className="flex flex-wrap items-center gap-2.5 border-b border-border-soft px-2.5 py-2 text-md last:border-b-0"
            >
              <b className={cx("font-semibold", rejected && "opacity-55")}>
                {change.entity}
              </b>
              <span
                className={cx(
                  "min-w-[120px] flex-1 text-sm text-text-muted",
                  rejected && "opacity-55",
                )}
              >
                {change.note}
              </span>
              <span
                className={cx(
                  "font-mono text-2xs",
                  rejected ? "text-danger" : "text-text-subtle",
                )}
              >
                {rejected ? "reject" : "→ follow-up"}
              </span>
              <Button
                size="sm"
                aria-pressed={rejected}
                onClick={() => {
                  toggle(change.seq);
                }}
              >
                {rejected ? "Keep for follow-up" : "Reject without feedback"}
              </Button>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto text-sm text-text-subtle">
          {carried} to follow-up · {reject.length} rejected
        </span>
        <button type="button" className={CANCEL_BTN} onClick={close}>
          Cancel
        </button>
        <Button
          variant="gradient"
          size="md"
          onClick={() => {
            onConfirm(reject);
            close();
          }}
        >
          Merge accepted changes
        </Button>
      </div>
    </dialog>
  );
}
