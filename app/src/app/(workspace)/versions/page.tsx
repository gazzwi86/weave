"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Versions & changes route container: one query for the proposals slice, one
 * for the governance slice (its derived SHACL warning count feeds the
 * compliance chips), and the stage-a-change mutation posting to
 * POST /api/v1/proposals/{id}/changes. Renders exactly one template per state.
 * useSearchParams (the ?newProposal= token) needs a Suspense boundary to prerender.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { VersionsTemplate } from "@ui/templates/versions/VersionsTemplate";
import { firstFailingRuleId } from "@ui/templates/versions/versionsDerive";

import { api, toProblem } from "@/lib/api/client";
import type { GovernanceResponse } from "@/lib/schemas/governance";
import type { ExploreGraphResponse } from "@/lib/schemas/graph";
import type {
  MergeResponse,
  NewChange,
  NewProposal,
  Proposal,
  ProposalsResponse,
} from "@/lib/schemas/proposals";

import { useGates } from "../useGates";

function VersionsContainer() {
  const router = useRouter();
  const gates = useGates();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const newProposalToken = searchParams.get("newProposal") ?? undefined;

  const proposalsQuery = useQuery({
    queryKey: ["proposals"],
    queryFn: () => api<ProposalsResponse>("/api/v1/proposals"),
  });
  // Warning count only — if this slice fails (chaos), degrade to 0 instead of
  // erroring the page, the way the chrome degrades its notification bell.
  const governanceQuery = useQuery({
    queryKey: ["governance"],
    queryFn: () => api<GovernanceResponse>("/api/v1/governance"),
  });
  // The real graph entities — feeds the Modify/Remove picker so a staged
  // change can only ever reference something that actually exists.
  const graphQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
  });
  const stageChange = useMutation({
    mutationFn: ({ id, change }: { id: string; change: NewChange }) =>
      api(`/api/v1/proposals/${id}/changes`, {
        method: "POST",
        body: JSON.stringify(change),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["proposals"] }),
  });
  const reviewChange = useMutation({
    mutationFn: ({
      id,
      seq,
      status,
      reviewNote,
    }: {
      id: string;
      seq: number;
      status: "accepted" | "rejected";
      reviewNote?: string;
    }) =>
      api(`/api/v1/proposals/${id}/changes/${String(seq)}`, {
        method: "PATCH",
        body: JSON.stringify({ status, reviewNote }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["proposals"] }),
  });
  const createProposal = useMutation({
    mutationFn: (proposal: NewProposal) =>
      api<Proposal>("/api/v1/proposals", {
        method: "POST",
        body: JSON.stringify(proposal),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["proposals"] }),
  });
  // The body carries the disposition of the changes the merge is NOT taking: the seqs
  // the pre-merge modal marked "reject without feedback". Everything else non-accepted
  // is carried to a follow-up proposal server-side — which is why the invalidate below
  // matters more than it used to: a merge can now CREATE a proposal.
  const mergeProposal = useMutation({
    mutationFn: ({ id, reject }: { id: string; reject: readonly number[] }) =>
      api<MergeResponse>(`/api/v1/proposals/${id}/merge`, {
        method: "POST",
        body: JSON.stringify({ reject }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["proposals"] }),
  });
  const publishVersion = useMutation({
    mutationFn: (releaseNote: string) =>
      api(`/api/v1/versions`, { method: "POST", body: JSON.stringify({ releaseNote }) }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["proposals"] }),
  });

  if (proposalsQuery.isPending) return <LoadingPane label="Loading versions & changes" />;
  if (proposalsQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(proposalsQuery.error)}
        onRetry={() => void proposalsQuery.refetch()}
      />
    );

  const slice = proposalsQuery.data.data;
  return (
    <VersionsTemplate
      gates={gates}
      currentVersion={slice.currentVersion}
      versions={slice.versions}
      proposals={slice.proposals}
      tripleDiffs={slice.tripleDiffs}
      warningCount={governanceQuery.data?.data.stats.warnings ?? 0}
      violationCount={governanceQuery.data?.data.stats.violations ?? 0}
      failingRuleId={firstFailingRuleId(governanceQuery.data?.data.rules ?? [])}
      openNewProposalToken={newProposalToken}
      entities={
        graphQuery.data?.data.nodes.map((node) => ({
          id: node.id,
          name: node.name,
          kindLabel: graphQuery.data.data.kinds[node.kind].label,
        })) ?? []
      }
      onStageChange={async (id, change) => {
        await stageChange.mutateAsync({ id, change });
      }}
      onReviewChange={(id, seq, status, reviewNote) => {
        reviewChange.mutate({ id, seq, status, reviewNote });
      }}
      onCreateProposal={async (proposal) =>
        (await createProposal.mutateAsync(proposal)).data
      }
      onMerge={async (id, reject) =>
        (await mergeProposal.mutateAsync({ id, reject })).data
      }
      onPublish={async (releaseNote) => {
        await publishVersion.mutateAsync(releaseNote);
      }}
      onViewOnCanvas={() => {
        router.push("/explore");
      }}
      onViewRules={() => {
        router.push("/governance?tab=rules");
      }}
      onOpenRule={(ruleId) => {
        router.push(
          ruleId === undefined
            ? "/governance?tab=rules"
            : `/governance?tab=rules&rule=${encodeURIComponent(ruleId)}`,
        );
      }}
    />
  );
}

export default function VersionsPage() {
  return (
    <Suspense>
      <VersionsContainer />
    </Suspense>
  );
}
