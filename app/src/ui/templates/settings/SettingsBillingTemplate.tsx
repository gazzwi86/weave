"use client";

import { useState } from "react";

import { KChip } from "@ui/atoms/KChip";
import { DataTable, type DataTableColumn } from "@ui/molecules/data-table/DataTable";
import { KpiRow } from "@ui/molecules/stat/KpiRow";
import { StatCard } from "@ui/molecules/stat/StatCard";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";

/**
 * SettingsBillingTemplate — the mock's `#sub-set-billing`: three KPIs (all
 * DERIVED from the usage rows and the ledger — never hardcoded) and the usage
 * table grouped by Model / Provider / Tier via chips. Every number traces to
 * the `ai_call` ledger (0022), so an empty table means no model has been
 * called, not a missing feed.
 *
 * There used to be a fourth KPI and a budget-burn bar here, gated on a
 * monthly cap (0022). Removed 0029: `provider_model` ships with every price
 * NULL, so spend was always $0.00 against any cap — a bar that could never
 * fill. Spend itself is real and stays.
 */
export interface UsageRow {
  group: string;
  tokens: number;
  runs: number;
}

export interface SettingsBillingTemplateProps {
  /** This calendar month's SUM over the call ledger (0022). */
  spendUsd: number;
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
  spendUsd,
  usage30d,
}: Readonly<SettingsBillingTemplateProps>) {
  const [groupBy, setGroupBy] = useState<GroupBy>("model");

  // Derived, one source of truth: totals are sums over the per-model rows.
  const totalTokens = usage30d.model.reduce((s, r) => s + r.tokens, 0);
  const totalRuns = usage30d.model.reduce((s, r) => s + r.runs, 0);

  return (
    <main className="h-full overflow-y-auto bg-bg px-6 py-6 pb-8">
      <div className="mx-auto max-w-[820px]">
        <PageHeader eyebrow="Settings" title="Billing" sub="What Weave is using." />
        <KpiRow columns={3}>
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
            value={`$${spendUsd.toFixed(2)}`}
            label="spent this month"
            title="This calendar month's SUM over the AI call ledger. Priced models only — unpriced models add $0."
          />
        </KpiRow>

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
