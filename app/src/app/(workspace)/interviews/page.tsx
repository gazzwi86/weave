"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Interviews route container: the interviews slice (requests + live session +
 * completed results), workspace members as SME options, and open proposals
 * for the send-claims footer.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import {
  aiConfigured,
  InterviewsTemplate,
} from "@ui/templates/interviews/InterviewsTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { ModelsConfig } from "@/lib/schemas/models";
import type { InterviewsResponse } from "@/lib/schemas/interviews";
import type { Member } from "@/lib/schemas/members";
import type { ProposalsResponse } from "@/lib/schemas/proposals";

import { useGates } from "../useGates";

export default function InterviewsPage() {
  const router = useRouter();
  const gates = useGates();
  // .SPEC.md §7 connect-key state: no connected provider → the AI half is paused.
  const modelsQuery = useQuery({
    queryKey: ["models-config"],
    queryFn: () => api<ModelsConfig>("/api/v1/models-config"),
  });
  const aiDisabled =
    modelsQuery.data !== undefined && !aiConfigured(modelsQuery.data.data.providers);

  const interviewsQuery = useQuery({
    queryKey: ["interviews"],
    queryFn: () => api<InterviewsResponse>("/api/v1/interviews"),
  });
  const membersQuery = useQuery({
    queryKey: ["members"],
    queryFn: () => api<Member[]>("/api/v1/members"),
  });
  const proposalsQuery = useQuery({
    queryKey: ["proposals"],
    queryFn: () => api<ProposalsResponse>("/api/v1/proposals"),
  });

  if (interviewsQuery.isPending || membersQuery.isPending || proposalsQuery.isPending)
    return <LoadingPane label="Loading interviews" />;
  if (interviewsQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(interviewsQuery.error)}
        onRetry={() => void interviewsQuery.refetch()}
      />
    );
  if (membersQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(membersQuery.error)}
        onRetry={() => void membersQuery.refetch()}
      />
    );
  if (proposalsQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(proposalsQuery.error)}
        onRetry={() => void proposalsQuery.refetch()}
      />
    );

  // SME options = human workspace members who aren't the requester.
  const smeOptions = membersQuery.data.data
    .filter((m) => m.type === "person" && m.you !== true)
    .map((m) => m.name);
  const proposals = proposalsQuery.data.data.proposals
    .filter((p) => p.status !== "merged")
    .map((p) => ({ id: p.id, name: p.name }));
  const interviews = interviewsQuery.data.data;

  return (
    <InterviewsTemplate
      gates={gates}
      requests={interviews.requests}
      session={interviews.session}
      results={interviews.results}
      smeOptions={smeOptions}
      proposals={proposals}
      aiDisabled={aiDisabled}
      onConnectKey={() => {
        router.push("/settings/models");
      }}
    />
  );
}
