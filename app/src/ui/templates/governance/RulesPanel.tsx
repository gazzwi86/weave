"use client";

import { cx } from "@ui/atoms/cx";
import { KpiRow } from "@ui/molecules/stat/KpiRow";
import { StatCard } from "@ui/molecules/stat/StatCard";
import type { GatedProps } from "@ui/atoms/PermissionNote";
import { RuleRow } from "@ui/molecules/rule-row/RuleRow";
import type { RuleFail } from "@ui/molecules/rule-row/RuleRow";

import type { GovernanceResponse, Rule } from "@/lib/schemas/governance";

import { ruleHealth } from "./governanceDerive";

/**
 * RulesPanel — the Governance Rules tab (Q5=C severity split): derived KPI
 * tiles, the per-shape health strip, and the RuleRow table with each
 * sh:ValidationResult behind its expander. Violation gates writes; Warning /
 * Info only report here.
 */
export interface RulesPanelProps {
  rules: readonly Rule[];
  stats: GovernanceResponse["stats"];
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

export function RulesPanel({
  rules,
  stats,
  kindColors,
  expandedRule,
  onToggleRule,
  onFixWithAI,
  onOpenInstance,
  onEditRule,
  onRetireRule,
  editGate,
}: Readonly<RulesPanelProps>) {
  return (
    <div>
      <KpiRow>
        <StatCard
          value={stats.shapes}
          label="active rules (shapes)"
          title="A shape is one machine-checked rule — e.g. 'every dataset must carry a data classification'. Checked automatically on every save."
        />
        <StatCard
          value={stats.violations}
          label="violations — block saves"
          accent="bad"
          title="Serious breaches — the edit is rejected at save with a plain-English reason. Fix these before anything can publish."
        />
        <StatCard
          value={stats.warnings}
          label="warnings — reported only"
          accent="warn"
          title="Worth fixing, not urgent — warnings are reported here and on Overview but never block a save or publish."
        />
      </KpiRow>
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
                "mt-0.5 font-mono text-[18px] font-semibold",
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
      <div className="overflow-hidden rounded-lg border border-border bg-surface">
        {rules.map((rule) => (
          <RuleRow
            key={rule.id}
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
        ))}
      </div>
      <p className="mb-0 mt-2.5 text-xs leading-relaxed text-text-subtle">
        Severity is the gate/monitor split:{" "}
        <b className="font-semibold text-danger">Violation</b> blocks the write at save ·{" "}
        <b className="font-semibold text-warn">Warning</b> and Info only report here.
        Every result row is a{" "}
        <span className="font-mono text-2xs">sh:ValidationResult</span> — focus node,
        path, value, message.
      </p>
    </div>
  );
}
