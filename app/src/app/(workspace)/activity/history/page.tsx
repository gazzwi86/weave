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

/** The mock's default 7-day window. */
const DEFAULT_FILTERS: ActivityLedgerFilters = {
  agent: "All agents",
  type: "all",
  from: "2026-07-17",
  to: "2026-07-23",
};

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
  const [filters, setFilters] = useState(DEFAULT_FILTERS);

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
        setFilters(DEFAULT_FILTERS);
      }}
    />
  );
}
