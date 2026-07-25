"use client";

import { Button } from "@ui/atoms/Button";
import { KpiRow } from "@ui/molecules/stat/KpiRow";
import { StatCard } from "@ui/molecules/stat/StatCard";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";

import type { ActivityStats, AgentBar, AgentKind } from "./activityDerive";

/**
 * ActivityOverviewTemplate — the mock's `#sub-aud-dashboard`: 4 derived KPIs
 * (incl. the human · AI · MCP agent split), activity-by-agent bars and a
 * recent-activity list that deep-links into the History ledger.
 */
export interface RecentActivity {
  id: string;
  activity: string;
  agent: string;
  onBehalfOf?: string;
  when: string;
  kind: AgentKind;
}

export interface ActivityOverviewTemplateProps {
  stats: ActivityStats;
  bars: readonly AgentBar[];
  recent: readonly RecentActivity[];
  onOpenHistory: () => void;
  /** A recent row was clicked — open the ledger at that activity. */
  onOpenActivity: (id: string) => void;
}

/** Bar/dot hue per agent kind (mock: humans accent, AI violet, MCP teal). */
const KIND_COLOR: Record<AgentKind, string> = {
  person: "var(--color-accent)",
  ai: "#A78BFA",
  mcp: "#2DD4BF",
};

const KIND_TAG: Record<AgentKind, string | undefined> = {
  person: undefined,
  ai: "AI",
  mcp: "MCP",
};

export function ActivityOverviewTemplate({
  stats,
  bars,
  recent,
  onOpenHistory,
  onOpenActivity,
}: Readonly<ActivityOverviewTemplateProps>) {
  const max = Math.max(1, ...bars.map((b) => b.count));
  return (
    <main className="h-full overflow-y-auto bg-bg px-6 py-6 pb-8">
      <div className="mx-auto max-w-[1220px]">
        <PageHeader
          eyebrow="Activity"
          title="Overview"
          sub="Who — or what — changed the model this week. Every activity is recorded as PROV-O provenance: the agent, what it used, and what it generated."
        />
        <KpiRow columns={4}>
          <StatCard value={stats.total} label="activities · 7d" />
          <StatCard
            value={`${String(stats.human)} · ${String(stats.ai)} · ${String(stats.mcp)}`}
            label={
              <>
                human · AI · MCP{" "}
                <span className="font-mono text-[11px]">
                  (prov:Person / prov:SoftwareAgent)
                </span>
              </>
            }
            title="Who did the work — people, software agents like the Weave agent, and external MCP clients. In PROV terms: prov:Person / prov:SoftwareAgent."
          />
          <StatCard value={stats.entitiesTouched} label="entities touched" />
          <StatCard value={stats.merged} label="proposals merged" accent="ok" />
        </KpiRow>

        <div className="mt-4 grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
          <SideCard title="Activity by agent — 7 days" className="mb-0">
            {bars.map((b) => (
              <div
                key={b.name}
                className="flex items-center gap-2.5 border-b border-border-soft py-[7px] text-[13.5px] last:border-b-0"
              >
                <span className="w-[130px] truncate font-medium text-text">
                  {b.name}
                  {KIND_TAG[b.kind] !== undefined && (
                    <span
                      className="ml-1 font-mono text-[10px]"
                      style={{ color: KIND_COLOR[b.kind] }}
                    >
                      {KIND_TAG[b.kind]}
                    </span>
                  )}
                </span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-[3px] bg-overlay">
                  <span
                    className="block h-full rounded-[3px]"
                    style={{
                      width: `${String(Math.round((b.count / max) * 100))}%`,
                      background: KIND_COLOR[b.kind],
                    }}
                  />
                </span>
                <span className="w-11 text-right font-mono text-[12.5px] text-text-muted">
                  {b.count}
                </span>
              </div>
            ))}
          </SideCard>

          <SideCard title="Recent activity" className="mb-0">
            {recent.map((e) => (
              <button
                key={e.id}
                type="button"
                className="flex w-full cursor-pointer gap-[9px] border-b border-border-soft py-[7px] text-left text-sm text-text-muted last:border-b-0 hover:text-text"
                onClick={() => {
                  onOpenActivity(e.id);
                }}
              >
                <span
                  className="mt-[5px] h-[7px] w-[7px] flex-none rounded-full"
                  style={{ background: KIND_COLOR[e.kind] }}
                />
                <span>
                  <b className="font-semibold text-text">{e.activity}</b> — {e.agent}
                  {e.onBehalfOf !== undefined && ` for ${e.onBehalfOf}`}
                  <span className="ml-1.5 text-xs text-text-subtle">{e.when}</span>
                </span>
              </button>
            ))}
            <Button className="mt-2.5 w-full justify-center" onClick={onOpenHistory}>
              Open the history
            </Button>
          </SideCard>
        </div>

        <p className="mt-4 text-[12.5px] text-text-subtle">
          AI activities always name the human they acted for (
          <span className="font-mono text-[11.5px]">prov:actedOnBehalfOf</span>) and keep
          the prompt that drove them (
          <span className="font-mono text-[11.5px]">prov:hadPlan</span>) — open any row in
          the history to see both.
        </p>
      </div>
    </main>
  );
}
