"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Goals & drivers route container: the drivers slice (drivers derived from
 * constraint entities + raw goals) gates the page; the explore-graph slice
 * supplies chip colors and the stratum-grouped entity option list the goal
 * form needs — it degrades to id-only chips and no picker options if it fails.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { DriversTemplate } from "@ui/templates/drivers/DriversTemplate";
import type { GoalOptionGroup } from "@ui/templates/drivers/GoalDrawer";

import { api, toProblem } from "@/lib/api/client";
import type { DriversResponse } from "@/lib/schemas/drivers";
import type { ExploreGraphResponse } from "@/lib/schemas/graph";

export default function DriversPage() {
  const router = useRouter();
  const driversQuery = useQuery({
    queryKey: ["drivers"],
    queryFn: () => api<DriversResponse>("/api/v1/drivers"),
  });
  const graphQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
  });

  if (driversQuery.isPending) return <LoadingPane label="Loading goals & drivers" />;
  if (driversQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(driversQuery.error)}
        onRetry={() => void driversQuery.refetch()}
      />
    );

  const slice = driversQuery.data.data;
  const graph = graphQuery.data?.data;

  const chipRefs =
    graph === undefined
      ? {}
      : Object.fromEntries(
          graph.nodes.map((n) => [
            n.id,
            { name: n.name, color: graph.kinds[n.kind].color },
          ]),
        );

  // Non-constraint entities, grouped by stratum, for the goal links picker.
  const linkGroups: GoalOptionGroup[] =
    graph === undefined
      ? []
      : Object.entries(graph.strata).map(([stratumId, stratum]) => ({
          label: stratum.label,
          options: graph.nodes
            .filter(
              (n) => n.kind !== "constraint" && graph.kinds[n.kind].stratum === stratumId,
            )
            .map((n) => ({ id: n.id, name: n.name })),
        }));

  return (
    <DriversTemplate
      drivers={slice.drivers}
      goals={slice.goals}
      chipRefs={chipRefs}
      linkGroups={linkGroups}
      onOpenEntity={(id) => {
        router.push(`/explore?select=${encodeURIComponent(id)}`);
      }}
    />
  );
}
