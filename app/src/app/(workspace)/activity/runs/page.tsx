"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Activity → Inference runs: queries the ledger for reasoning activities only
 * (server-side type filter) and derives the runs table from them — the runs
 * ARE ledger rows, so this screen always agrees with History.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { ActivityRunsTemplate } from "@ui/templates/activity/ActivityRunsTemplate";
import { deriveRuns } from "@ui/templates/activity/activityDerive";
import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";

import { api, toProblem } from "@/lib/api/client";
import type { ActivityResponse } from "@/lib/schemas/activity";


export default function ActivityRunsRoute() {
  const router = useRouter();
  const query = useQuery({
    queryKey: ["activity", "reasoning"],
    queryFn: () => api<ActivityResponse>("/api/v1/activity?type=reasoning"),
  });

  if (query.isPending) return <LoadingPane label="Loading inference runs" />;
  if (query.isError)
    return (
      <ErrorPane problem={toProblem(query.error)} onRetry={() => void query.refetch()} />
    );

  const runs = deriveRuns(query.data.data.items);

  return (
    <ActivityRunsTemplate
      runs={runs}
      latestScope={runs[0]?.scope}
      onOpenInsights={() => {
        router.push("/insights");
      }}
    />
  );
}
