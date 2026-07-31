"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Activity → History: owns the ledger filters and passes them to the BFF as
 * query params (agent / type / from / to — filtering is server-side, per the
 * activity route contract). The template renders the same filtered entries in
 * both the List and Timeline views.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
  ActivityHistoryTemplate,
  type ActivityLedgerFilters,
} from "@ui/templates/activity/ActivityHistoryTemplate";
import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";

import { api, toProblem } from "@/lib/api/client";
import { ActivityTypeSchema, type ActivityResponse } from "@/lib/schemas/activity";

/** ISO date (UTC) `days` before today. */
function isoDateDaysAgo(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** The default 7-day window, computed at render — not a fixed date range. */
function defaultFilters(): ActivityLedgerFilters {
  return {
    agent: "All agents",
    type: "all",
    from: isoDateDaysAgo(7),
    to: isoDateDaysAgo(0),
  };
}

/**
 * Display labels for the ledger's activity types. Keyed off `ActivityTypeSchema`
 * (the store/API's shared source of truth) so TS breaks the build if a type is
 * added or removed here without updating its label — the dropdown can't drift
 * from what the store actually records.
 */
const TYPE_LABELS: Record<(typeof ActivityTypeSchema.options)[number], string> = {
  publish: "Publish",
  merge: "Merge",
  edit: "Edit",
  ai: "AI draft",
  ingest: "Import",
  reasoning: "Reasoning",
  interview: "Interview",
  term: "Term",
  member: "Member",
};

export const TYPE_OPTIONS = [
  { value: "all", label: "All" },
  ...ActivityTypeSchema.options.map((value) => ({ value, label: TYPE_LABELS[value] })),
];

function searchOf(filters: ActivityLedgerFilters): string {
  const params = new URLSearchParams();
  if (filters.agent !== "All agents") params.set("agent", filters.agent);
  if (filters.type !== "all") params.set("type", filters.type);
  if (filters.from !== "") params.set("from", filters.from);
  if (filters.to !== "") params.set("to", filters.to);
  return params.toString();
}

export default function ActivityHistoryRoute() {
  const [filters, setFilters] = useState(defaultFilters);

  const query = useQuery({
    queryKey: ["activity", filters],
    queryFn: () => api<ActivityResponse>(`/api/v1/activity?${searchOf(filters)}`),
    placeholderData: (prev) => prev,
  });

  if (query.isPending) return <LoadingPane label="Loading the history" />;
  if (query.isError)
    return (
      <ErrorPane problem={toProblem(query.error)} onRetry={() => void query.refetch()} />
    );

  const { agents, items } = query.data.data;

  return (
    <ActivityHistoryTemplate
      entries={items}
      totalCount={query.data.total ?? items.length}
      agents={agents}
      agentOptions={["All agents", ...Object.keys(agents)]}
      typeOptions={TYPE_OPTIONS}
      filters={filters}
      onFilterChange={setFilters}
      onReset={() => {
        setFilters(defaultFilters());
      }}
    />
  );
}
