"use client";

import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";

/**
 * VersionTimeline — the mock's published-versions rail (`.timeline` on the
 * Versions page): a vertical line of `.tl-card`s, latest dot glowing accent,
 * release notes, per-version Diff / View-on-canvas actions and the frozen
 * compliance-snapshot chips (`.echip`).
 */
export interface PublishedVersion {
  /** "v14" — rendered mono. */
  id: string;
  /** "2026-07-23 09:12". */
  publishedAt: string;
  by: string;
  latest?: boolean;
  /** Release notes, e.g. "6 changes — …". */
  notes: string;
  /** Version this one diffs against — shows the "Diff vs vN" button. */
  diffVs?: string;
  /** Compliance snapshot frozen at publish, e.g. "Rules pass (SHACL) · 3 warnings". */
  compliance?: readonly string[];
}

export interface VersionTimelineProps {
  versions: readonly PublishedVersion[];
  /** Open the diff for this version (vs its `diffVs`). */
  onDiff: (id: string) => void;
  onViewOnCanvas: (id: string) => void;
}

export function VersionTimeline({
  versions,
  onDiff,
  onViewOnCanvas,
}: Readonly<VersionTimelineProps>) {
  return (
    <ol className="relative list-none pl-6 before:absolute before:bottom-2 before:left-2 before:top-2 before:w-0.5 before:rounded-[1px] before:bg-border-strong">
      {versions.map((v) => (
        <li key={v.id} className="relative pb-[18px] pl-3">
          <span
            aria-hidden
            className={cx(
              "absolute -left-[22px] top-1.5 h-3 w-3 rounded-full border-2",
              v.latest
                ? "border-accent bg-accent shadow-[0_0_10px_rgb(34_211_238/0.6)]"
                : "border-border-strong bg-surface",
            )}
          />
          <div className="rounded-lg border border-border bg-surface px-4 py-3.5 transition-colors duration-150 hover:border-accent">
            <div className="mb-1 flex items-center gap-2.5">
              <span className="font-mono text-[15px] font-semibold text-text">
                {v.id}
              </span>
              {v.latest && (
                <span className="rounded-full border border-success/30 bg-success/14 px-[7px] py-px text-2xs font-bold tracking-[0.05em] text-success">
                  latest
                </span>
              )}
              <span className="ml-auto font-mono text-sm text-text-subtle">
                {v.publishedAt} · {v.by}
              </span>
            </div>
            <p className="mb-2.5 mt-1 text-md text-text-muted">{v.notes}</p>
            {v.compliance !== undefined && v.compliance.length > 0 && (
              <div className="mb-2.5 flex flex-wrap gap-1.5">
                {v.compliance.map((c) => (
                  <span
                    key={c}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-hover px-2 py-[3px] text-sm text-text"
                  >
                    <span aria-hidden className="text-success">
                      <svg
                        width="11"
                        height="11"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    </span>
                    {c}
                  </span>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              {v.diffVs !== undefined && (
                <Button onClick={() => onDiff(v.id)}>
                  <Icon name="git" size={12} />
                  Diff vs {v.diffVs}
                </Button>
              )}
              <Button onClick={() => onViewOnCanvas(v.id)}>
                <Icon name="graph" size={12} />
                View on canvas
              </Button>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
