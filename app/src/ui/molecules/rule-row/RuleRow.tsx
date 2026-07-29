"use client";

import type { KeyboardEvent, MouseEvent } from "react";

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
  const stop = (fn: () => void) => (event: MouseEvent) => {
    event.stopPropagation();
    fn();
  };
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onToggle();
    }
  };
  return (
    <div className={cx("border-b border-border-soft last:border-b-0", className)}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={onToggle}
        onKeyDown={handleKeyDown}
        className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-hover"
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
        <div className="w-[220px] flex-none">
          <b className="font-mono text-sm">{id}</b>
        </div>
        <div className="min-w-0 flex-1">
          <span className="text-md text-text-muted">“{message}”</span>
          <div className="mt-[3px] font-mono text-2xs text-text-subtle">{constraint}</div>
        </div>
        <span
          className="flex-none rounded-full bg-overlay px-2 py-[2px] text-xs font-semibold"
          style={targetColor === undefined ? undefined : { color: targetColor }}
        >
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
        {(onEdit ?? onDelete) && (
          <span className="flex flex-none gap-1">
            {onEdit && (
              <IconButton
                size="sm"
                aria-label={`Edit ${id}`}
                {...editGate}
                onClick={stop(onEdit)}
              >
                <PencilIcon />
              </IconButton>
            )}
            {onDelete && (
              <IconButton
                size="sm"
                aria-label={`Retire ${id}`}
                {...editGate}
                onClick={stop(onDelete)}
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
