"use client";

import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import { Spinner } from "@ui/atoms/Spinner";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { Drawer } from "@ui/organisms/feedback/Drawer";

import type { ProofRow } from "./whyDerive";

/**
 * WhyDrawer — the Why? panel over a derived fact's proof tree (Phase 4
 * task 6, .claude/plans/axioms-and-reasoner.md §19.7, §7.4). Pure template:
 * the container (DerivationsPanel) owns the fetch and passes flattened rows.
 *
 * Every row is a sentence `flattenProof` (whyDerive.ts) already composed
 * from `renderClaimSentence` output the proof route rendered server-side —
 * no free-form prose anywhere in this component. A derived row's own
 * premises are the rows indented immediately below it: the whole tree
 * arrives in one fetch (the proof route walks it eagerly), so "a derived
 * premise opens its own proof" is the indentation itself, not a second
 * round trip. An asserted leaf is inert — there is nothing further to open.
 */
export interface WhyDrawerProps {
  open: boolean;
  /** The target fact's own rendered sentence — the drawer's headline. */
  factSentence: string;
  loading: boolean;
  /** Set when the proof fetch failed; `rows` is ignored while set. */
  error?: string;
  rows: readonly ProofRow[];
  onClose: () => void;
  /** Jumps to the check drawer for the fact's own rule — absent when the
   *  root fact has no rule to show (should not happen for a derived fact,
   *  but keeps the footer button optional rather than assuming). */
  onEditRule?: () => void;
}

export function WhyDrawer({
  open,
  factSentence,
  loading,
  error,
  rows,
  onClose,
  onEditRule,
}: Readonly<WhyDrawerProps>) {
  return (
    <Drawer
      open={open}
      title="Derived fact"
      icon={
        <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-accent-soft text-accent">
          <Icon name="brain" size={14} />
        </span>
      }
      onClose={onClose}
      footer={
        <>
          {onEditRule !== undefined && (
            <Button variant="line" size="md" onClick={onEditRule}>
              View rule
            </Button>
          )}
          <Button variant="gradient" size="md" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 p-5">
        <p className="m-0 text-md leading-[1.55] text-text-muted">
          This fact was not asserted by anyone. A rule concluded it. Here is the proof,
          down to the asserted facts a person put there.
        </p>
        <blockquote className="m-0 rounded-md border border-border-soft bg-raised px-3 py-2.5 text-md text-text">
          “{factSentence}”
        </blockquote>
        {loading && (
          <div className="flex items-center gap-2.5 py-4 text-md text-text-muted">
            <Spinner size={16} label="Loading proof" />
            Loading proof…
          </div>
        )}
        {!loading && error !== undefined && (
          <EmptyState icon="shield" title="Could not load this proof">
            {error}
          </EmptyState>
        )}
        {!loading && error === undefined && (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {rows.map((row, index) => (
              <li
                // Preorder rows have no stable id of their own — the proof tree
                // is rebuilt fresh per fetch and never reordered in place.
                key={index}
                style={{ marginLeft: `${String(row.depth * 18)}px` }}
                className={cx(
                  "rounded-md border px-2.5 py-1.5 text-sm",
                  row.derived
                    ? "border-accent/30 bg-accent-soft/40 text-text"
                    : "border-border-soft bg-surface text-text-subtle",
                )}
              >
                {row.sentence}
                {!row.derived && (
                  <span className="ml-2 font-mono text-2xs uppercase tracking-[.06em] text-text-subtle">
                    asserted
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        <span className="text-xs text-text-subtle">
          Derived premises open their own proof, shown indented below. Asserted premises
          are the leaves — a human put them there, so there is nothing further to open.
        </span>
      </div>
    </Drawer>
  );
}
