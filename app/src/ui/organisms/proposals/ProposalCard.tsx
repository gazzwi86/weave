"use client";

import type { ReactNode } from "react";

import { Avatar } from "@ui/atoms/Avatar";
import { cx } from "@ui/atoms/cx";
import { Pill } from "@ui/atoms/Pill";
import { ReviewProgress, reviewCounts } from "@ui/molecules/change-row/ReviewProgress";

/**
 * ProposalCard — the mock's `.prop-card` head: owner avatar, name, status
 * pill, ADD/MOD/DEL/PAGE count chips, the shared `ReviewProgress` meter (open
 * proposals — it used to hand-roll a second copy of that markup),
 * opened/merged date and a chevron. The expanded detail is page-level —
 * inject it via `children` (rendered only while `open`).
 */
export type ProposalStatus = "open" | "draft" | "merged";
export type ChangeTag = "ADD" | "MOD" | "DEL" | "PAGE";

export interface ProposalChange {
  entity: string;
  kind: string;
  tag: ChangeTag;
  note: string;
  /** Review outcome — what the progress meter counts (`reviewed` is gone). */
  status?: "pending" | "accepted" | "rejected";
}

export interface Proposal {
  id: string;
  name: string;
  status: ProposalStatus;
  owner: string;
  opened: string;
  mergedOn?: string;
  intent?: string;
  changes: readonly ProposalChange[];
}

export interface ProposalCardProps {
  proposal: Proposal;
  /** Expanded state — accent border + `children` rendered (mock `.open-detail`). */
  open?: boolean;
  onOpen: (id: string) => void;
  /** The expanded detail panel (change rows, actions…) — page-level concern. */
  children?: ReactNode;
}

/** Count chip treatments per tag (mock `.chg-tag .chg-*`). */
const TAG_CHIPS: Record<ChangeTag, { prefix: string; className: string }> = {
  ADD: { prefix: "+", className: "text-success bg-success/14" },
  MOD: { prefix: "~", className: "text-warn bg-warn/14" },
  // Danger is the darkest status hue (#ef4444): its own 14% tint lifts the
  // backdrop enough to drop the chip to 4.29:1. 8% keeps it red and clears AA.
  DEL: { prefix: "−", className: "text-danger bg-danger/8" },
  PAGE: { prefix: "¶", className: "text-accent bg-accent-soft" },
};

const TAG_ORDER: readonly ChangeTag[] = ["ADD", "MOD", "DEL", "PAGE"];

export function ProposalCard({
  proposal,
  open = false,
  onOpen,
  children,
}: Readonly<ProposalCardProps>) {
  const counts = reviewCounts(proposal.changes);

  return (
    <div
      className={cx(
        "mb-2.5 overflow-hidden rounded-lg border bg-surface transition-colors duration-150",
        open ? "border-accent" : "border-border hover:border-border-strong",
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full cursor-pointer flex-wrap items-center gap-2.5 px-[15px] py-3 text-left"
        onClick={() => onOpen(proposal.id)}
      >
        <Avatar name={proposal.owner} size={22} />
        <span className="text-[14.5px] font-semibold text-text">{proposal.name}</span>
        <Pill variant={proposal.status}>{proposal.status}</Pill>
        {TAG_ORDER.map((tag) => {
          const count = proposal.changes.filter((c) => c.tag === tag).length;
          return (
            count > 0 && (
              <span
                key={tag}
                className={cx(
                  "flex-none rounded-sm px-1.5 py-px font-mono text-2xs font-bold tracking-[0.04em]",
                  TAG_CHIPS[tag].className,
                )}
              >
                {TAG_CHIPS[tag].prefix}
                {count}
              </span>
            )
          );
        })}
        {proposal.status === "open" && counts.total > 0 ? (
          <ReviewProgress {...counts} className="flex-1" />
        ) : (
          <span className="flex-1" />
        )}
        <span className="flex-none text-sm text-text-subtle">
          {proposal.status === "merged" && proposal.mergedOn !== undefined
            ? `merged ${proposal.mergedOn}`
            : `opened ${proposal.opened}`}
        </span>
        <span
          aria-hidden
          className={cx(
            "inline-flex transition-transform duration-150",
            open && "rotate-90",
          )}
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m9 18 6-6-6-6" />
          </svg>
        </span>
      </button>
      {open && children}
    </div>
  );
}
