"use client";

import { useState } from "react";

import { Avatar } from "@ui/atoms/Avatar";
import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";

import { MarkdownDiff } from "./MarkdownDiff";
import type { DiffLine } from "./MarkdownDiff";

/**
 * RevisionList — a page's PROV revision chain, newest first (mock `.wk-rev`
 * rows in the history drawer): who / when / what changed, with an inline
 * markdown diff toggled per revision where one exists.
 */
export interface Revision {
  who: string;
  when: string;
  /** What the revision changed, in one sentence. */
  summary: string;
  diff?: readonly DiffLine[];
}

export interface RevisionListProps {
  /** Newest first — each entry is prov:wasRevisionOf the one below it. */
  revisions: readonly Revision[];
  /** Notified when a diff is revealed (index into `revisions`). */
  onViewDiff?: (index: number) => void;
  className?: string;
}

export function RevisionList({
  revisions,
  onViewDiff,
  className,
}: Readonly<RevisionListProps>) {
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());

  const toggle = (index: number) => {
    if (!open.has(index)) onViewDiff?.(index);
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  return (
    <ol className={cx("list-none", className)}>
      {revisions.map((rev, i) => (
        <li
          key={`${rev.who}-${rev.when}`}
          className="flex gap-[11px] border-b border-border-soft py-[13px] last:border-b-0"
        >
          <Avatar name={rev.who} size={22} />
          <div className="min-w-0 flex-1">
            <div className="text-md">
              <b className="text-text">{rev.who}</b>{" "}
              <span className="text-sm text-text-subtle">· {rev.when}</span>
            </div>
            <div className="mt-0.5 text-md text-text-muted">{rev.summary}</div>
            {rev.diff !== undefined && (
              <>
                <Button
                  size="sm"
                  className="mt-2"
                  aria-expanded={open.has(i)}
                  onClick={() => {
                    toggle(i);
                  }}
                >
                  {open.has(i) ? "Hide markdown diff" : "View markdown diff"}
                </Button>
                {open.has(i) && <MarkdownDiff lines={rev.diff} className="mt-2.5" />}
              </>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
