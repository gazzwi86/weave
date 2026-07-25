import type { ReactNode } from "react";

import { cx } from "@ui/atoms/cx";

/**
 * ConflictCard — the ClaimCard conflict variant (mock `.pick-card`): two SMEs
 * disagree on one question. Shows both claims with their source-utterance
 * jumps, an explanatory note, and an action slot (e.g. "Start a Delphi round"
 * button, or a resolved chip once sent).
 */
export interface ConflictOption {
  who: string;
  /** Their claim, quoted verbatim. */
  claim: string;
  /** Jump to the utterance the claim came from. */
  onSource: () => void;
}

export interface ConflictCardProps {
  /** The contested question, e.g. "Who owns setting par levels?". */
  question: string;
  options: readonly [ConflictOption, ConflictOption];
  /** What happens next — e.g. the Delphi explanation. */
  note?: string;
  /** Action slot, right-aligned under the note. */
  action?: ReactNode;
  className?: string;
}

function Option({ who, claim, onSource }: Readonly<ConflictOption>) {
  return (
    <div className="rounded-lg border border-border-strong bg-raised px-[11px] py-[9px] text-left text-md text-text-muted">
      <b className="text-text">{who}</b>
      <span className="mt-[3px] block font-mono text-2xs text-text-subtle">
        “{claim}”
      </span>
      <button
        type="button"
        onClick={onSource}
        title="Jump to the exact words this claim came from (prov:wasQuotedFrom)"
        className="mt-1.5 inline-flex cursor-pointer items-center gap-[5px] border-none bg-transparent p-0 font-mono text-sm text-accent hover:underline"
      >
        ↳ source utterance
      </button>
    </div>
  );
}

export function ConflictCard({
  question,
  options,
  note,
  action,
  className,
}: Readonly<ConflictCardProps>) {
  return (
    <div
      className={cx("rounded-lg border border-warn/50 bg-surface px-3.5 py-3", className)}
    >
      <div className="mb-2 flex items-center gap-2 text-md">
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--color-warn)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="flex-none"
        >
          <path d="M12 9v4M12 17h.01" />
          <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
        </svg>
        <b className="text-text">Two SMEs disagree — {question}</b>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {options.map((o) => (
          <Option key={o.who} {...o} />
        ))}
      </div>
      {(note !== undefined || action !== undefined) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
          {note !== undefined && <span className="text-sm text-text-muted">{note}</span>}
          {action !== undefined && <span className="ml-auto">{action}</span>}
        </div>
      )}
    </div>
  );
}
