import type { ReactNode } from "react";

import { ConfidenceBar } from "@ui/atoms/ConfidenceBar";
import { cx } from "@ui/atoms/cx";
import { Pill } from "@ui/atoms/Pill";

/**
 * ClaimCard — one claim extracted from an interview (mock's results
 * `.mut-card`): the verbatim quote, its confidence, the technique beat it
 * came out of, an optional typed-mutation chip slot (that chip is owned by
 * the mutation-card agent — pass it as a ReactNode), and the
 * source-utterance jump (prov:wasQuotedFrom).
 */
export interface ClaimCardProps {
  /** The claim, quoted verbatim from the transcript. */
  text: string;
  /** Extraction confidence, 0–100. */
  confidence: number;
  /** The technique beat this claim came out of. */
  technique: string;
  /** Jump to the exact words the claim came from. */
  onSource: () => void;
  /** Typed-mutation chip slot (ADD/MOD tag + label) or wiki-draft chip. */
  mutation?: ReactNode;
  className?: string;
}

export function ClaimCard({
  text,
  confidence,
  technique,
  onSource,
  mutation,
  className,
}: Readonly<ClaimCardProps>) {
  return (
    <div
      className={cx("rounded-lg border border-border bg-surface px-3 py-2.5", className)}
    >
      <div className="text-md font-semibold text-text">“{text}”</div>
      <ConfidenceBar value={confidence} className="mt-[5px]" />
      <div className="mt-[7px] flex flex-wrap items-center gap-1.5">
        <Pill title="The technique beat this came out of.">{technique}</Pill>
        {mutation}
        <button
          type="button"
          onClick={onSource}
          title="Jump to the exact words this claim came from (prov:wasQuotedFrom)"
          className="ml-auto inline-flex cursor-pointer items-center gap-[5px] border-none bg-transparent p-0 font-mono text-sm text-accent hover:underline"
        >
          ↳ source utterance
        </button>
      </div>
    </div>
  );
}
