"use client";

import { cx } from "@ui/atoms/cx";
import type { GatedProps } from "@ui/atoms/PermissionNote";
import { RuleRow } from "@ui/molecules/rule-row/RuleRow";
import type { RuleFail } from "@ui/molecules/rule-row/RuleRow";

import type {
  DecisionQueueItem,
  Rule,
  SinglePointOfFailure,
} from "@/lib/schemas/governance";

import { ruleHealth } from "./axiomsDerive";
import { deriveCheckRows, groupChecks } from "./checksDerive";

/**
 * ChecksPanel — the Rules → Checks tab (Phase 3b task 1, reshaped off the
 * panel Phase 3a moved here, .claude/plans/axioms-and-reasoner.md §19.6): derived KPI
 * tiles, the per-shape health strip, then every `sh:ValidationReport` shape
 * grouped by the policy document it came from, each row carrying its
 * `applicable` badge (`shacl/applicability.ts` via `checksDerive.ts`) and
 * failures/targets fraction ahead of its expander. Violation blocks a merge
 * that introduces a new violation on a touched node (.SPEC.md §6/§7 — not an
 * immediate save-time gate); Warning / Info only report here.
 */
export interface ChecksPanelProps {
  rules: readonly Rule[];
  /** Violations ranked by blast radius, highest cost first (T11) — replaces
   *  the old shapes/violations/warnings scoreboard with the queue an analyst
   *  actually works from. */
  decisionQueue: readonly DecisionQueueItem[];
  singlePointsOfFailure: readonly SinglePointOfFailure[];
  kindColors: Readonly<Partial<Record<string, string>>>;
  expandedRule: string | null;
  onToggleRule: (id: string) => void;
  onFixWithAI: (rule: Rule, fail: RuleFail) => void;
  onOpenInstance: (node: string) => void;
  onEditRule: (rule: Rule) => void;
  onRetireRule: (rule: Rule) => void;
  /** Gate attributes for the per-row Edit/Retire actions. */
  editGate?: GatedProps;
}

const HEALTH_TONE = {
  ok: "text-success",
  warn: "text-warn",
  bad: "text-danger",
} as const;

export function ChecksPanel({
  rules,
  decisionQueue,
  singlePointsOfFailure,
  kindColors,
  expandedRule,
  onToggleRule,
  onFixWithAI,
  onOpenInstance,
  onEditRule,
  onRetireRule,
  editGate,
}: Readonly<ChecksPanelProps>) {
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  const groups = groupChecks(deriveCheckRows(rules));
  return (
    <div>
      <h2 className="m-0 mb-2 text-sm font-semibold uppercase tracking-[.06em] text-text-subtle">
        Decision queue — highest blast radius first
      </h2>
      {decisionQueue.length === 0 ? (
        <p className="mb-4 text-xs text-text-subtle">No open violations or warnings.</p>
      ) : (
        <div className="mb-4 overflow-hidden rounded-lg border border-border bg-surface">
          {decisionQueue.slice(0, 10).map((item, i) => (
            <div
              key={`${item.ruleId}-${item.node}-${String(i)}`}
              className="flex items-center justify-between gap-3 border-b border-border-soft px-3 py-1.5 text-xs last:border-b-0"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className={cx(
                    "font-mono text-2xs",
                    item.severity === "violation" ? "text-danger" : "text-warn",
                  )}
                >
                  {item.severity}
                </span>
                <span className="truncate font-mono">{item.ruleId}</span>
                <button
                  type="button"
                  className="truncate text-text-subtle underline decoration-dotted"
                  onClick={() => {
                    onOpenInstance(item.node);
                  }}
                >
                  {item.node}
                </button>
              </span>
              <span
                className="shrink-0 font-mono text-2xs text-text-subtle"
                title="Blast radius — distinct things this node serves (the serving connector). Higher cost if it breaks."
              >
                blast radius {item.blastRadius}
              </span>
            </div>
          ))}
        </div>
      )}
      {singlePointsOfFailure.length > 0 && (
        <div className="mb-4">
          <h2 className="m-0 mb-2 text-sm font-semibold uppercase tracking-[.06em] text-text-subtle">
            Single points of failure
          </h2>
          <div className="overflow-hidden rounded-lg border border-border bg-surface">
            {singlePointsOfFailure.map((spof) => (
              <div
                key={spof.node}
                className="border-b border-border-soft px-3 py-1.5 text-xs last:border-b-0"
              >
                <button
                  type="button"
                  className="font-mono text-text-subtle underline decoration-dotted"
                  onClick={() => {
                    onOpenInstance(spof.node);
                  }}
                >
                  {spof.node}
                </button>{" "}
                is the only source serving{" "}
                <span className="font-mono">{spof.targets.join(", ")}</span> — no
                alternate.
              </div>
            ))}
          </div>
        </div>
      )}
      <h2 className="m-0 mb-2 text-sm font-semibold uppercase tracking-[.06em] text-text-subtle">
        Shape health — pass rate per shape
      </h2>
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-5">
        {ruleHealth(rules).map((health) => (
          <div
            key={health.id}
            title={`${String(health.failing)} failing of in-scope targets`}
            className="rounded-lg border border-border bg-surface px-3 py-2.5"
          >
            <div className="truncate font-mono text-2xs text-text-subtle">
              {health.id}
            </div>
            <div
              className={cx(
                "mt-0.5 font-mono text-[22px] font-semibold",
                HEALTH_TONE[health.tone],
              )}
            >
              {health.pct}%
              <span className="ml-1.5 text-xs font-normal text-text-subtle">
                {health.failing > 0 ? `${String(health.failing)} failing` : "pass"}
              </span>
            </div>
          </div>
        ))}
      </div>
      {groups.map((group) => (
        <div key={group.document} className="mb-4">
          <h2 className="m-0 mb-2 flex items-baseline gap-2 text-sm font-semibold uppercase tracking-[.06em] text-text-subtle">
            {group.document}
            <span className="font-mono text-2xs font-normal normal-case tracking-normal text-text-subtle">
              {group.failures}/{group.targets} failing
            </span>
          </h2>
          <div className="overflow-hidden rounded-lg border border-border bg-surface">
            {group.rows.map((row) => {
              const rule = byId.get(row.axiomIri);
              if (rule === undefined) return null;
              return (
                <div key={row.axiomIri}>
                  <div className="flex items-center justify-between border-b border-border-soft bg-overlay px-3 py-1 text-2xs text-text-muted">
                    <span>{row.badge ?? ""}</span>
                    <span className="font-mono">
                      {row.failures}/{row.targets} failing
                    </span>
                  </div>
                  <RuleRow
                    id={rule.id}
                    message={rule.message}
                    constraint={rule.constraint}
                    target={rule.targetLabel}
                    targetColor={kindColors[rule.targetKind]}
                    severity={rule.severity}
                    targets={rule.targets}
                    fails={rule.fails}
                    note={rule.note}
                    expanded={expandedRule === rule.id}
                    onToggle={() => {
                      onToggleRule(rule.id);
                    }}
                    onFixWithAI={(fail) => {
                      onFixWithAI(rule, fail);
                    }}
                    onOpenInstance={onOpenInstance}
                    onEdit={() => {
                      onEditRule(rule);
                    }}
                    onDelete={() => {
                      onRetireRule(rule);
                    }}
                    editGate={editGate}
                  />
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <p className="mb-0 mt-2.5 text-xs leading-relaxed text-text-subtle">
        Severity is the gate/monitor split:{" "}
        <b className="font-semibold text-danger">Violation</b> blocks the merge if it
        introduces a new violation on a node it touches ·{" "}
        <b className="font-semibold text-warn">Warning</b> and Info only report here.
        Every result row is a{" "}
        <span className="font-mono text-2xs">sh:ValidationResult</span> — focus node,
        path, value, message. Rows are grouped by the policy document that shape enforces;
        a badge names a shape that cannot yet check anything.
      </p>
    </div>
  );
}
