"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Insights route container: fetches the graph (published version for the run
 * panel + consistency banner) and open proposals (Apply flow); the inference
 * feed itself is canned in the template until a BFF reasoner slice exists.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { InsightsTemplate } from "@ui/templates/insights/InsightsTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { ExploreGraphResponse } from "@/lib/schemas/graph";
import type { ProposalsResponse } from "@/lib/schemas/proposals";

export default function InsightsPage() {
  const router = useRouter();
  const graphQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
  });
  const proposalsQuery = useQuery({
    queryKey: ["proposals"],
    queryFn: () => api<ProposalsResponse>("/api/v1/proposals"),
  });

  if (graphQuery.isPending || proposalsQuery.isPending)
    return <LoadingPane label="Loading the reasoner run" />;
  if (graphQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(graphQuery.error)}
        onRetry={() => void graphQuery.refetch()}
      />
    );
  if (proposalsQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(proposalsQuery.error)}
        onRetry={() => void proposalsQuery.refetch()}
      />
    );

  const proposals = proposalsQuery.data.data.proposals
    .filter((p) => p.status !== "merged")
    .map((p) => ({ id: p.id, name: p.name }));

  return (
    <InsightsTemplate
      currentVersion={graphQuery.data.data.currentVersion}
      proposals={proposals}
      onOpenEntity={(id) => {
        router.push(`/explore?select=${encodeURIComponent(id)}`);
      }}
      onViewCanvas={() => {
        router.push("/explore");
      }}
    />
  );
}
