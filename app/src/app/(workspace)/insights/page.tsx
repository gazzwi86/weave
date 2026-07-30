"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Insights route container: reads the cached advisor run, triggers a new one,
 * and promotes a card onto a proposal through the ordinary staging route. The
 * promote call is `POST /api/v1/proposals/{id}/changes` on purpose — an insight
 * has no privileged path into the graph.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { InsightsTemplate } from "@ui/templates/insights/InsightsTemplate";

import { api, toProblem } from "@/lib/api/client";
import type {
  InsightCard,
  InsightRunEnqueued,
  InsightsResponse,
} from "@/lib/schemas/insights";
import type { ProposalsResponse } from "@/lib/schemas/proposals";

import { useGates } from "../useGates";

export default function InsightsPage() {
  const gates = useGates();
  const queryClient = useQueryClient();

  const insightsQuery = useQuery({
    queryKey: ["insights"],
    queryFn: () => api<InsightsResponse>("/api/v1/insights"),
    // The job runs in the background; poll while it does, then stop.
    refetchInterval: (query) =>
      query.state.data?.data.run?.status === "running" ? 2000 : false,
  });
  const proposalsQuery = useQuery({
    queryKey: ["proposals"],
    queryFn: () => api<ProposalsResponse>("/api/v1/proposals"),
  });
  const runInsights = useMutation({
    mutationFn: () => api<InsightRunEnqueued>("/api/v1/insights", { method: "POST" }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["insights"] }),
  });
  const promote = useMutation({
    mutationFn: ({ card, proposalId }: { card: InsightCard; proposalId: string }) =>
      api(`/api/v1/proposals/${proposalId}/changes`, {
        method: "POST",
        body: JSON.stringify(card.change),
      }),
    // The template owns the toast: a route container may not import an organism
    // (eslint architecture guardrail), and the drawer that raised the promote is
    // where the person is looking when the answer arrives.
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["proposals"] }),
  });

  if (insightsQuery.isPending || proposalsQuery.isPending)
    return <LoadingPane label="Loading the advisor" />;
  if (insightsQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(insightsQuery.error)}
        onRetry={() => void insightsQuery.refetch()}
      />
    );
  if (proposalsQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(proposalsQuery.error)}
        onRetry={() => void proposalsQuery.refetch()}
      />
    );

  const run = insightsQuery.data.data.run;
  const proposals = proposalsQuery.data.data.proposals
    .filter((p) => p.status !== "merged")
    .map((p) => ({ id: p.id, name: p.name }));

  return (
    <InsightsTemplate
      run={run}
      busy={runInsights.isPending || run?.status === "running"}
      proposals={proposals}
      gates={gates}
      onRun={() => void runInsights.mutateAsync()}
      onPromote={async (card, proposalId) => {
        if (card.change !== null) await promote.mutateAsync({ card, proposalId });
      }}
    />
  );
}
