"use client";

import { Pill } from "@ui/atoms/Pill";
import { cx } from "@ui/atoms/cx";
import { ChangeTag } from "@ui/molecules/mutation-card/ChangeTag";
import type { ChangeTagVariant } from "@ui/molecules/mutation-card/ChangeTag";

/**
 * ChangeRow — the mock's `.chlog-row`: one reviewable line of a proposal's
 * changelog. Entity name, kind pill, ADD/MOD/DEL/PAGE tag, the human sentence
 * of what changed, and a mark-reviewed checkbox (disabled once merged).
 * Reviewed rows dim. Pair with `ReviewProgress` for the meter.
 */
export type ChangeRowTag = "ADD" | "MOD" | "DEL" | "PAGE";

const TAG_VARIANT: Record<ChangeRowTag, ChangeTagVariant> = {
  ADD: "add",
  MOD: "mod",
  DEL: "del",
  PAGE: "page",
};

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
}: Readonly<ChangeRowProps>) {
  return (
    <div
      className={cx(
        "flex items-center gap-[9px] border-b border-border-soft px-2.5 py-[7px] text-md last:border-b-0",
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
    </div>
  );
}
