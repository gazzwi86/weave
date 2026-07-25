"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Activity → Overview: one query against the PROV ledger slice; every number
 * (KPIs, agent bars, recent rows) is DERIVED via the template layer's
 * activityDerive helpers — one source of truth with History and Runs.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { ActivityOverviewTemplate } from "@ui/templates/activity/ActivityOverviewTemplate";
import {
  agentKind,
  deriveActivityStats,
  deriveAgentBars,
} from "@ui/templates/activity/activityDerive";
import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";

import { api, toProblem } from "@/lib/api/client";
import type { ActivityResponse } from "@/lib/schemas/activity";


const RECENT_COUNT = 6;

export default function ActivityOverviewRoute() {
  const router = useRouter();
  const query = useQuery({
    queryKey: ["activity"],
    queryFn: () => api<ActivityResponse>("/api/v1/activity"),
  });

  if (query.isPending) return <LoadingPane label="Loading activity" />;
  if (query.isError)
    return (
      <ErrorPane problem={toProblem(query.error)} onRetry={() => void query.refetch()} />
    );

  const { agents, items } = query.data.data;
  const fallback = { initials: "?", type: "Person" as const };

  return (
    <ActivityOverviewTemplate
      stats={deriveActivityStats(items, agents)}
      bars={deriveAgentBars(items, agents)}
      recent={items.slice(0, RECENT_COUNT).map((e) => ({
        id: e.id,
        activity: e.activity,
        agent: e.agent,
        onBehalfOf: e.onBehalfOf,
        when: e.when,
        kind: agentKind(agents[e.agent] ?? fallback),
      }))}
      onOpenHistory={() => {
        router.push("/activity/history");
      }}
      onOpenActivity={() => {
        router.push("/activity/history");
      }}
    />
  );
}
