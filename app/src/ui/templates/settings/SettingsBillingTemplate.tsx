"use client";

import { useState } from "react";

import { KChip } from "@ui/atoms/KChip";
import { DataTable, type DataTableColumn } from "@ui/molecules/data-table/DataTable";
import { KpiRow } from "@ui/molecules/stat/KpiRow";
import { StatCard } from "@ui/molecules/stat/StatCard";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";

/**
 * SettingsBillingTemplate — the mock's `#sub-set-billing`: four KPIs (all
 * DERIVED from the usage rows + budget — never hardcoded), the budget-burn
 * bar with alert/hard-stop ticks, and the usage table grouped by
 * Model / Provider / Tier via chips. Every number traces to the `ai_call`
 * ledger (0022), so an empty table means no model has been called, not a
 * missing feed.
 */
export interface UsageRow {
  group: string;
  tokens: number;
  runs: number;
}

export interface BillingBudget {
  enabled: boolean;
  /** Null only while budgeting is off. */
  monthlyCapUsd: number | null;
  /** Derived: this month's SUM over the call ledger (0022). */
  spendUsd: number;
  alertAtPct: number;
}

export interface SettingsBillingTemplateProps {
  budget: BillingBudget;
  usage30d: {
    model: readonly UsageRow[];
    provider: readonly UsageRow[];
    tier: readonly UsageRow[];
  };
}

type GroupBy = "model" | "provider" | "tier";

// The dimensions the LEDGER has (0022). "User" and "Activity" used to sit here
// and were seed fixtures nothing measured: `complete()` knows which model it
// called, for which tier, at which provider, and nothing about who asked.
const GROUP_CHIPS: readonly { id: GroupBy; label: string }[] = [
  { id: "model", label: "Model" },
  { id: "provider", label: "Provider" },
  { id: "tier", label: "Tier" },
];

/** 1_240_000 → "1.24M", 76_000 → "76k". */
export const formatTokens = (n: number): string =>
  n >= 1_000_000
    ? `${(n / 1_000_000).toFixed(2).replace(/0$/, "")}M`
    : `${String(Math.round(n / 1000))}k`;

const COLUMNS: readonly DataTableColumn<UsageRow>[] = [
  { id: "group", header: "Group", render: (r) => r.group },
  {
    id: "tokens",
    header: "Tokens",
    width: "120px",
    render: (r) => <span className="font-mono text-sm">{formatTokens(r.tokens)}</span>,
  },
  {
    id: "runs",
    header: "Runs",
    width: "100px",
    render: (r) => <span className="font-mono text-sm">{String(r.runs)}</span>,
  },
];

export function SettingsBillingTemplate({
  budget,
  usage30d,
}: Readonly<SettingsBillingTemplateProps>) {
  const [groupBy, setGroupBy] = useState<GroupBy>("model");

  // Derived, one source of truth: totals are sums over the per-model rows.
  const totalTokens = usage30d.model.reduce((s, r) => s + r.tokens, 0);
  const totalRuns = usage30d.model.reduce((s, r) => s + r.runs, 0);
  const cap = budget.enabled ? budget.monthlyCapUsd : null;
  const pct = cap === null ? 0 : Math.min(100, Math.round((budget.spendUsd / cap) * 100));

  return (
    <main className="h-full overflow-y-auto bg-bg px-6 py-6 pb-8">
      <div className="mx-auto max-w-[820px]">
        <PageHeader
          eyebrow="Settings"
          title="Billing & budgets"
          sub="What Weave is using, and the caps that keep it inside budget."
        />
        <KpiRow columns={4}>
          <StatCard
            value={formatTokens(totalTokens)}
            label="AI usage (tokens) · 30d"
            title="Tokens are the meter for AI usage — roughly ¾ of a word each. A typical publish check uses a few thousand."
          />
          <StatCard
            value={totalRuns}
            label="AI runs · 30d"
            title="One run = one AI job — an import scan, a reasoning pass, a publish check, a chat answer."
          />
          <StatCard
            value={cap === null ? "off" : `$${String(cap)}/mo`}
            label="workspace cap"
            title="The monthly spending ceiling for the whole workspace — set on Models & AI."
          />
          <StatCard
            value={`${String(pct)}%`}
            label={`spent this month · $${budget.spendUsd.toFixed(2)}`}
            accent="warn"
            title="How much of the cap is already spent this month. Alert fires at 80%; the hard stop pauses AI at 100%."
          />
        </KpiRow>

        <SideCard title="Budget burn — this month" className="mt-4">
          <div className="relative mt-1 mb-6 h-2.5 rounded-[5px] bg-overlay">
            <div
              className="h-full rounded-[5px] bg-accent-gradient"
              style={{ width: `${String(pct)}%` }}
            />
            <span
              className="absolute top-[-3px] h-4 w-px bg-warn"
              style={{ left: `${String(budget.alertAtPct)}%` }}
            >
              <span className="absolute top-4 left-[-24px] text-2xs whitespace-nowrap text-warn">
                alert {budget.alertAtPct}%
              </span>
            </span>
            <span className="absolute top-[-3px] left-full h-4 w-px bg-danger">
              <span className="absolute top-4 left-[-52px] text-2xs whitespace-nowrap text-danger">
                hard stop 100%
              </span>
            </span>
          </div>
          <p className="text-xs text-text-subtle">
            At 100% Weave hard-stops AI calls before they&rsquo;re made. Caps cascade
            Company → Domain → Project — the tighter value wins.
          </p>
        </SideCard>

        <div className="mt-4 mb-4 flex items-center justify-between gap-4">
          <h2 className="text-xs font-bold tracking-[.08em] text-text-subtle uppercase">
            Usage by {GROUP_CHIPS.find((c) => c.id === groupBy)?.label.toLowerCase()} — 30
            days
          </h2>
          <div className="flex gap-1.5">
            {GROUP_CHIPS.map((c) => (
              <KChip
                key={c.id}
                label={c.label}
                active={groupBy === c.id}
                dimmed={groupBy !== c.id}
                onClick={() => {
                  setGroupBy(c.id);
                }}
              />
            ))}
          </div>
        </div>
        <DataTable
          label="AI usage"
          columns={COLUMNS}
          rows={usage30d[groupBy]}
          rowKey={(r) => r.group}
        />
      </div>
    </main>
  );
}
