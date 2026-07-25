"use client";

import { Button } from "@ui/atoms/Button";
import { DataTable, type DataTableColumn } from "@ui/molecules/data-table/DataTable";
import { KpiRow } from "@ui/molecules/stat/KpiRow";
import { StatCard } from "@ui/molecules/stat/StatCard";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";

import type { InferenceRun } from "./activityDerive";

/**
 * ActivityRunsTemplate — the mock's `#sub-aud-runs`: reasoning-run KPIs and a
 * runs table. Runs ARE the ledger's reasoning activities (deriveRuns), so this
 * table always agrees with the History screen — one source of truth.
 */
export interface ActivityRunsTemplateProps {
  runs: readonly InferenceRun[];
  /** The version the latest run read, e.g. "v14". */
  latestScope?: string;
  /** "Open Reasoning" / per-row Review — the Insights page. */
  onOpenInsights: () => void;
}

export function ActivityRunsTemplate({
  runs,
  latestScope,
  onOpenInsights,
}: Readonly<ActivityRunsTemplateProps>) {
  const inferred = runs.reduce((sum, r) => sum + r.inferred, 0);

  const columns: DataTableColumn<InferenceRun>[] = [
    { id: "when", header: "When", width: "150px", render: (r) => r.when },
    {
      id: "profile",
      header: "Profile",
      width: "140px",
      render: (r) => (
        <span className="rounded-[5px] bg-accent-soft px-1.5 py-0.5 font-mono text-xs text-accent">
          {r.profile}
        </span>
      ),
    },
    { id: "scope", header: "Scope", width: "100px", render: (r) => r.scope },
    {
      id: "inferred",
      header: "Inferred",
      width: "110px",
      render: (r) => (
        <span className="font-mono text-[12.5px] text-success">
          +{r.inferred} links
        </span>
      ),
    },
    {
      id: "consistency",
      header: "Consistency",
      render: () => <span className="text-success">consistent</span>,
    },
    {
      id: "review",
      width: "90px",
      render: () => <span className="text-[12.5px] text-accent">Review →</span>,
    },
  ];

  return (
    <main className="h-full overflow-y-auto bg-bg px-6 py-6 pb-8">
      <div className="mx-auto max-w-[1220px]">
        <div className="flex items-start justify-between gap-4">
          <PageHeader
            eyebrow="Activity"
            title="Inference runs"
            sub="Every reasoning run over the model — what profile ran, what it inferred, and whether the model stayed consistent."
          />
          <Button className="h-8 flex-none" onClick={onOpenInsights}>
            Open Reasoning
          </Button>
        </div>
        <KpiRow>
          <StatCard value={runs.length} label="runs · 7d" />
          <StatCard value={`+${String(inferred)}`} label="links inferred · 7d" />
          <StatCard
            value="Consistent"
            label={`latest OWL check on ${latestScope ?? "the model"}`}
            accent="ok"
          />
        </KpiRow>
        <div className="mt-4">
          <DataTable
            label="Inference runs"
            columns={columns}
            rows={runs}
            rowKey={(r) => r.id}
            onRowClick={() => {
              onOpenInsights();
            }}
            empty="No reasoning runs in this window."
          />
        </div>
        <p className="mt-3 text-[12.5px] text-text-subtle">
          Each run is itself a{" "}
          <span className="font-mono text-[11.5px]">prov:Activity</span> in the ledger
          — it used a published version and generated inferred links you can review on
          the Insights page.
        </p>
      </div>
    </main>
  );
}
