import { Fragment } from "react";

import { cx } from "@ui/atoms/cx";

/**
 * BeatRail — interview technique-beat progress (mock `.iv-beats`):
 * consent → anchor → technique loop → teach-back. Beats before `current`
 * render done (✓, success), `current` renders active (accent, "· now"),
 * the rest pending. `current === beats.length` marks every beat done.
 */
export interface BeatRailProps {
  /** Technique-beat labels in session order, e.g. ["Consent", "Concrete anchor", "Laddering loop", "Teach-back"]. */
  beats: readonly string[];
  /** Index of the current beat. */
  current: number;
  className?: string;
}

const BEAT_BASE = "rounded-full border px-2.5 py-[3px] text-sm whitespace-nowrap";

const beatClasses = (state: "done" | "current" | "pending"): string => {
  if (state === "done") return cx(BEAT_BASE, "border-success/40 text-success");
  if (state === "current")
    return cx(BEAT_BASE, "border-accent bg-accent-soft font-semibold text-accent");
  return cx(BEAT_BASE, "border-border-soft text-text-subtle");
};

export function BeatRail({ beats, current, className }: Readonly<BeatRailProps>) {
  return (
    <ol
      aria-label="Session beats"
      className={cx("flex flex-wrap items-center gap-1.5", className)}
    >
      {beats.map((beat, i) => {
        let state: "done" | "current" | "pending" = "pending";
        if (i < current) state = "done";
        else if (i === current) state = "current";
        return (
          <Fragment key={beat}>
            {i > 0 && (
              <span aria-hidden className="h-px w-3 flex-none bg-border-strong" />
            )}
            <li
              aria-current={state === "current" ? "step" : undefined}
              className={beatClasses(state)}
            >
              {state === "done" && "✓ "}
              {beat}
              {state === "current" && " · now"}
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}
