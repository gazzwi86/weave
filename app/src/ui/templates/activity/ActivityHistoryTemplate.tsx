"use client";

import { useState } from "react";

import { Avatar } from "@ui/atoms/Avatar";
import { Tabs } from "@ui/molecules/tabs/Tabs";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";
import {
  LedgerTable,
  type LedgerFilters,
  type ProvAgent,
} from "@ui/organisms/ledger/LedgerTable";
import { provSentence } from "@ui/organisms/ledger/provSentence";

import { agentKind, axisLabels, type TimelineEntry } from "./activityDerive";

/* Containers may not import organisms — these are part of this template's API. */
export type {
  LedgerFilters as ActivityLedgerFilters,
  ProvAgent as ActivityProvAgent,
} from "@ui/organisms/ledger/LedgerTable";

/**
 * ActivityHistoryTemplate — the mock's `#sub-aud-ledger`: the PROV ledger
 * (LedgerTable organism) with a List | Timeline toggle. Timeline is a simple
 * agent-swimlane view (humans above, software agents below); clicking a block
 * shows its provenance detail. Filtering is the container's job — both views
 * render the same filtered entries.
 */
export interface ActivityHistoryTemplateProps {
  entries: readonly TimelineEntry[];
  totalCount: number;
  agents: Readonly<Record<string, ProvAgent>>;
  agentOptions: readonly string[];
  typeOptions: readonly { value: string; label: string }[];
  filters: LedgerFilters;
  onFilterChange: (next: LedgerFilters) => void;
  onReset: () => void;
}

const VIEW_TABS = [
  { id: "ledger", label: "List" },
  { id: "timeline", label: "Timeline" },
] as const;

/* Stagger rows so neighbouring blocks don't overlap; busy lanes get three. */
const stackTops = (count: number): number[] => (count > 3 ? [3, 23, 43] : [4, 24]);

function LaneAvatar({ agent }: Readonly<{ agent: ProvAgent }>) {
  const kind = agentKind(agent);
  if (kind === "person") return <Avatar name={agent.initials} size={22} />;
  return <Avatar name={agent.initials} variant={kind} size={22} />;
}

function Swimlanes({
  entries,
  agents,
  from,
  onSelect,
  selectedId,
}: Readonly<{
  entries: readonly TimelineEntry[];
  agents: Readonly<Record<string, ProvAgent>>;
  from: string;
  onSelect: (id: string) => void;
  selectedId?: string;
}>) {
  const names = Object.keys(agents);
  const humans = names.filter(
    (n) => agents[n].type === "Person" && entries.some((e) => e.agent === n),
  );
  const ais = names.filter((n) => agents[n].type === "SoftwareAgent");

  const lane = (name: string, ai: boolean) => {
    const mine = [...entries]
      .filter((e) => e.agent === name)
      .sort((a, b) => a.day + a.dayFraction - (b.day + b.dayFraction));
    const tops = stackTops(mine.length);
    return (
      <div key={name} className="flex items-center gap-2.5 py-[3px]">
        <span className="flex w-[150px] flex-none items-center gap-2 truncate text-[12.5px] font-medium">
          <LaneAvatar agent={agents[name] ?? { initials: "?", type: "Person" }} />
          {name}
        </span>
        <div
          className="relative flex-1 border-l border-border"
          style={{ height: mine.length > 3 ? 66 : 46 }}
        >
          {mine.map((e, k) => (
            <button
              key={e.id}
              type="button"
              title={`${e.activity} — ${e.when}`}
              className={`absolute h-[19px] max-w-[124px] cursor-pointer truncate rounded-md border px-1.5 text-[10.5px] leading-[17px] hover:brightness-125 ${
                ai
                  ? "border-[rgb(167_139_250/0.45)] bg-[rgb(167_139_250/0.14)] text-[#C4B5FD]"
                  : "border-accent/40 bg-accent-soft text-accent"
              } ${e.id === selectedId ? "z-[2] shadow-[0_0_0_2px_var(--color-accent)]" : ""}`}
              style={{
                left: `${Math.min(((e.day + e.dayFraction) / 7) * 100, 88).toFixed(1)}%`,
                top: tops[k % tops.length],
              }}
              onClick={() => {
                onSelect(e.id);
              }}
            >
              {e.activity}
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="pt-1">
      {humans.map((n) => lane(n, false))}
      <div className="mt-2 mb-1 ml-[160px] border-t border-dashed border-border-strong pt-1.5 text-[10.5px] font-bold tracking-[.08em] text-text-subtle uppercase">
        Software agents · prov:actedOnBehalfOf a person above
      </div>
      {ais.map((n) => lane(n, true))}
      <div className="mt-0.5 ml-[160px] flex border-t border-border pt-1">
        {axisLabels(from).map((d) => (
          <span key={d} className="flex-1 font-mono text-[10.5px] text-text-subtle">
            {d}
          </span>
        ))}
      </div>
    </div>
  );
}

function TimelineDetail({ entry }: Readonly<{ entry: TimelineEntry }>) {
  return (
    <SideCard title={`${entry.activity} · ${entry.when}`}>
      <div className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1 text-sm">
        <span className="text-text-subtle">Agent</span>
        <span className="text-text-muted">
          {entry.agent}
          {entry.onBehalfOf !== undefined &&
            ` · prov:actedOnBehalfOf → ${entry.onBehalfOf}`}
        </span>
        <span className="text-text-subtle">Used</span>
        <span className="text-text-muted">{entry.used.join(" · ") || "—"}</span>
        <span className="text-text-subtle">Generated</span>
        <span className="text-text-muted">{entry.generated.join(" · ") || "—"}</span>
      </div>
      <pre className="mt-2.5 overflow-x-auto rounded-md border border-border bg-overlay p-3 font-mono text-xs leading-[1.6] text-text-muted">
        {provSentence(entry)}
      </pre>
    </SideCard>
  );
}

export function ActivityHistoryTemplate({
  entries,
  totalCount,
  agents,
  agentOptions,
  typeOptions,
  filters,
  onFilterChange,
  onReset,
}: Readonly<ActivityHistoryTemplateProps>) {
  const [view, setView] = useState("ledger");
  const [selectedId, setSelectedId] = useState<string>();
  const selected = entries.find((e) => e.id === selectedId);

  return (
    <main className="h-full overflow-y-auto bg-bg px-6 py-6 pb-8">
      <div className="mx-auto max-w-[1340px]">
        <div className="flex items-start justify-between gap-4">
          <PageHeader
            eyebrow="Activity"
            title="History"
            sub="The provenance record, activity by activity. Expand a row for the PROV statement behind it."
          />
          <Tabs
            tabs={VIEW_TABS}
            activeId={view}
            onChange={setView}
            label="History view"
            className="border-b-0"
          />
        </div>
        {view === "ledger" ? (
          <LedgerTable
            entries={entries}
            totalCount={totalCount}
            agents={agents}
            agentOptions={agentOptions}
            typeOptions={typeOptions}
            filters={filters}
            onFilterChange={onFilterChange}
            onReset={onReset}
          />
        ) : (
          <>
            <SideCard
              title="Agent swimlanes — 7 days"
              actions={
                <span className="text-xs text-text-subtle">
                  humans above, software agents below · click a block for its provenance
                </span>
              }
              className="mb-3"
            >
              <Swimlanes
                entries={entries}
                agents={agents}
                from={filters.from}
                onSelect={setSelectedId}
                selectedId={selectedId}
              />
            </SideCard>
            {selected !== undefined && <TimelineDetail entry={selected} />}
          </>
        )}
      </div>
    </main>
  );
}
