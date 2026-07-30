"use client";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import type { GatedProps } from "@ui/atoms/PermissionNote";
import { SeverityBadge } from "@ui/atoms/SeverityBadge";
import { cx } from "@ui/atoms/cx";
import { PencilIcon, TrashIcon } from "@ui/molecules/mutation-card/icons";

/**
 * RuleRow — one SHACL shape from the mock's Rules table, standalone (div rows,
 * not <tr> — the expandable data-table pattern wasn't available). Header:
 * shape id, plain-English message + mono constraint, target, severity, failing
 * count. Expanding reveals each sh:ValidationResult (focus node / path / value
 * / message, verbatim) with fix-with-AI and open-instance actions, or the
 * conforms state.
 */
export interface RuleFail {
  /** Instance node id (for open-instance). */
  node: string;
  /** sh:focusNode IRI. */
  focus: string;
  /** sh:resultPath. */
  path: string;
  /** Offending value ("— (absent)" for missing). */
  value: string;
  /** sh:resultMessage, verbatim. */
  message: string;
}

export type RuleSeverity = "violation" | "warning" | "info";

export interface RuleRowProps {
  /** Shape id — e.g. "DatasetClassificationShape". */
  id: string;
  /** Plain-English rule message. */
  message: string;
  /** Mono constraint line — e.g. "sh:path bellbird:dataClassification · sh:minCount 1". */
  constraint: string;
  /** Target label — e.g. "Dataset · Field". */
  target: string;
  /** Kind color for the target chip. */
  targetColor?: string;
  severity: RuleSeverity;
  /** Total targets in scope (for the conforms message). */
  targets: number;
  fails: readonly RuleFail[];
  note?: string;
  expanded: boolean;
  onToggle: () => void;
  onFixWithAI: (fail: RuleFail) => void;
  onOpenInstance: (node: string) => void;
  onEdit?: () => void;
  onDelete?: () => void;
  /**
   * Permission-gate attributes for Edit/Retire (see atoms/PermissionNote.tsx).
   * Pre-built by the caller so this row carries no policy of its own; the
   * `aria-describedby` inside points at the panel's single visible reason.
   */
  editGate?: GatedProps;
  className?: string;
}

function FailDetail({
  fail,
  shapeId,
  severity,
  onFixWithAI,
  onOpenInstance,
}: Readonly<{
  fail: RuleFail;
  shapeId: string;
  severity: RuleSeverity;
  onFixWithAI: (fail: RuleFail) => void;
  onOpenInstance: (node: string) => void;
}>) {
  const kv = (label: string, value: string) => (
    <span>
      {label} <span className="font-mono text-[#9fd8e8]">{value}</span>
    </span>
  );
  return (
    <>
      <div className="text-[14px] text-text">
        {severity === "violation" ? "⛔" : "⚠"} {fail.message}{" "}
        <span className="font-mono text-2xs text-text-subtle">
          (sh:resultMessage, verbatim)
        </span>
      </div>
      <div className="flex flex-wrap gap-x-[18px] gap-y-1 text-sm text-text-muted">
        {kv("Focus node", fail.focus)}
        {kv("Path", fail.path)}
        {kv("Value", fail.value)}
        {kv("Source shape", `bellbird:${shapeId}`)}
      </div>
      <div className="mt-0.5 flex gap-2">
        <Button
          onClick={() => {
            onFixWithAI(fail);
          }}
        >
          <Icon name="sparkles" size={11} />
          Fix with AI
        </Button>
        <Button
          onClick={() => {
            onOpenInstance(fail.node);
          }}
        >
          Open instance
        </Button>
      </div>
    </>
  );
}

export function RuleRow({
  id,
  message,
  constraint,
  target,
  targetColor,
  severity,
  targets,
  fails,
  note,
  expanded,
  onToggle,
  onFixWithAI,
  onOpenInstance,
  onEdit,
  onDelete,
  editGate,
  className,
}: Readonly<RuleRowProps>) {
  const failing = fails.length > 0;
  const failColor = severity === "violation" ? "text-danger" : "text-warn";
  return (
    <div className={cx("border-b border-border-soft last:border-b-0", className)}>
      {/*
       * THE DISCLOSURE IS A REAL <button>, AND THE ROW ACTIONS ARE ITS SIBLINGS.
       * This was one `role="button"` div wrapping the whole row — Edit and Retire
       * included — which is axe `nested-interactive` (serious, ×5 on /governance,
       * measured 2026-07-30) and broken in fact, not only on paper: a screen
       * reader announces the row as a single button and the two controls inside
       * it are unreachable by its own semantics. Splitting it also DELETED the
       * hand-rolled `Enter`/`Space` keydown handler and the `stopPropagation`
       * wrapper the nested clicks needed — a real button brings both for free.
       * The clickable area is unchanged in practice: the button is the whole row
       * minus the two action icons, which were never meant to toggle it.
       */}
      <div className="flex items-center hover:bg-hover">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggle}
          // Same focus treatment as DataTable's clickable rows, for the same
          // reason: this is now the row's real control, so it owes a visible ring.
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 border-none bg-transparent px-3 py-2.5 text-left text-md text-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        >
          <span
            aria-hidden
            className={cx(
              "flex-none text-text-subtle transition-transform duration-150",
              expanded && "rotate-90",
            )}
          >
            <Icon name="chevron-down" size={13} strokeWidth={2} />
          </span>
          <span className="w-[220px] flex-none">
            <b className="font-mono text-sm">{id}</b>
          </span>
          <span className="block min-w-0 flex-1">
            <span className="text-md text-text-muted">“{message}”</span>
            <span className="mt-[3px] block font-mono text-2xs text-text-subtle">
              {constraint}
            </span>
          </span>
          {/*
           * The kind hue is a DOT, not the label colour. As text on `bg-overlay`
           * the tuned kind hues do not clear 4.5:1 — measured 3.72:1 for
           * `component` #3272FB (axe, serious, /governance 2026-07-30) — and
           * docs/standards/design/color.md only guarantees ≥4.5:1 for them on the
           * base navy, which is not the chip's background. As a ≥3:1 non-text
           * signal beside a `text-text-muted` label (5.24:1 on overlay) the hue
           * survives and the meaning is carried by the word. Same treatment as
           * atoms/KChip's `dotColor`, which already exists for this reason.
           */}
          <span className="flex flex-none items-center gap-1.5 rounded-full bg-overlay px-2 py-[2px] text-xs font-semibold text-text-muted">
            {targetColor !== undefined && (
              <span
                aria-hidden
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: targetColor }}
              />
            )}
            {target}
          </span>
          <SeverityBadge severity={severity} className="flex-none" />
          <span
            className={cx(
              "w-10 flex-none text-right font-mono text-sm",
              failing ? `font-semibold ${failColor}` : "text-success",
            )}
          >
            {failing ? fails.length : "pass"}
          </span>
        </button>
        {(onEdit ?? onDelete) && (
          <span className="flex flex-none gap-1 pr-3">
            {onEdit && (
              <IconButton
                size="sm"
                aria-label={`Edit ${id}`}
                {...editGate}
                onClick={onEdit}
              >
                <PencilIcon />
              </IconButton>
            )}
            {onDelete && (
              <IconButton
                size="sm"
                aria-label={`Retire ${id}`}
                {...editGate}
                onClick={onDelete}
              >
                <TrashIcon />
              </IconButton>
            )}
          </span>
        )}
      </div>
      {expanded && (
        <div className="flex flex-col gap-2 py-3.5 pr-4 pl-[46px]">
          {failing ? (
            fails.map((fail) => (
              <FailDetail
                key={fail.focus}
                fail={fail}
                shapeId={id}
                severity={severity}
                onFixWithAI={onFixWithAI}
                onOpenInstance={onOpenInstance}
              />
            ))
          ) : (
            <div className="text-[14px] text-success">
              ✓ Conforms — all {targets} targets pass.
              {note === undefined ? "" : ` ${note}`}
            </div>
          )}
          {failing && note !== undefined && (
            <div className="text-sm text-text-subtle">{note}</div>
          )}
        </div>
      )}
    </div>
  );
}
