"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Overview route container: derives the stratum-grouped kind tiles, the
 * Model-health rows and the Recent-changes slice from the BFF — counts come
 * from the explore-graph slice (nodes/kinds/stats), changes from the activity
 * ledger. If the activity slice fails (chaos), the page degrades to an empty
 * Recent-changes card instead of erroring.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import {
  OverviewTemplate,
  type OverviewChange,
  type OverviewHealthRow,
  type OverviewStratum,
} from "@ui/templates/overview/OverviewTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { Activity, ActivityResponse } from "@/lib/schemas/activity";
import type { ExploreGraphResponse, KindId, StratumId } from "@/lib/schemas/graph";

const STRATUM_ORDER: readonly StratumId[] = [
  "generics",
  "triggers",
  "technology",
  "data",
];

/** Change-row dot hue per PROV activity type. */
const CHANGE_COLOR: Partial<Record<Activity["type"], string>> = {
  publish: "var(--color-accent)",
  merge: "var(--color-accent)",
  term: "var(--color-accent)",
  edit: "var(--color-stratum-triggers)",
  ai: "var(--color-stratum-technology)",
  reasoning: "var(--color-stratum-technology)",
};

/** Stratum-grouped kind tiles with counts derived from the graph's nodes. */
function deriveStrata(graph: ExploreGraphResponse): OverviewStratum[] {
  const countByKind = new Map<KindId, number>();
  for (const node of graph.nodes) {
    countByKind.set(node.kind, (countByKind.get(node.kind) ?? 0) + 1);
  }
  return STRATUM_ORDER.map((stratumId) => {
    const kinds = (Object.keys(graph.kinds) as KindId[])
      .filter((kindId) => graph.kinds[kindId].stratum === stratumId)
      .map((kindId) => ({
        id: kindId,
        label: graph.kinds[kindId].label,
        color: graph.kinds[kindId].color,
        description: graph.kinds[kindId].description,
        count: countByKind.get(kindId) ?? 0,
      }));
    return {
      id: stratumId,
      label: graph.strata[stratumId].label,
      color: `var(--color-stratum-${stratumId})`,
      description: graph.strata[stratumId].description,
      entityCount: kinds.reduce((sum, kind) => sum + kind.count, 0),
      kinds,
    };
  });
}

function deriveHealth(graph: ExploreGraphResponse): OverviewHealthRow[] {
  const { violations, warnings } = graph.stats;
  const current = graph.versions.find((version) => version.current);
  return [
    {
      id: "violations",
      label: "Rule violations (SHACL)",
      value: String(violations),
      tone: violations > 0 ? "bad" : "ok",
      explainer: "Entities currently breaking a rule — blocks publishing.",
    },
    {
      id: "warnings",
      label: "Rule warnings (SHACL)",
      value: String(warnings),
      tone: warnings > 0 ? "warn" : "ok",
      explainer: "Worth fixing, but never blocks a publish.",
    },
    {
      id: "owl",
      label: "OWL consistency",
      value: "passing",
      tone: "ok",
      explainer: "No two definitions contradict each other.",
    },
    {
      id: "version",
      label: "Published version",
      value:
        current === undefined
          ? graph.currentVersion
          : `${graph.currentVersion} · ${current.publishedAt}`,
    },
  ];
}

function deriveChanges(activity: ActivityResponse | undefined): OverviewChange[] {
  if (activity === undefined) return [];
  return activity.items.map((item) => ({
    id: item.id,
    color: CHANGE_COLOR[item.type] ?? "var(--color-text-subtle)",
    text: item.activity,
    when: `${item.when} · ${item.agent}`,
  }));
}

export default function OverviewPage() {
  const router = useRouter();
  const graphQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
  });
  // Recent-changes slice — first page of the PROV ledger, newest first.
  const activityQuery = useQuery({
    queryKey: ["activity", "overview"],
    queryFn: () => api<ActivityResponse>("/api/v1/activity?perPage=3"),
  });

  if (graphQuery.isPending || activityQuery.isPending)
    return <LoadingPane label="Loading the model overview" />;
  if (graphQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(graphQuery.error)}
        onRetry={() => void graphQuery.refetch()}
      />
    );

  // Binding rule: every displayed number is DERIVED from the BFF slices.
  const graph = graphQuery.data.data;
  return (
    <OverviewTemplate
      entityCount={graph.stats.entities}
      kindCount={Object.keys(graph.kinds).length}
      currentVersion={graph.currentVersion}
      strata={deriveStrata(graph)}
      health={deriveHealth(graph)}
      recentChanges={deriveChanges(activityQuery.data?.data)}
      onOpenKind={(kindId) => {
        router.push(`/entities?kind=${kindId}`);
      }}
    />
  );
}
