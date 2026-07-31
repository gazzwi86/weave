"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Wiki route container: holds the selected-page state and feeds the template
 * from three slices — the wiki nav list, the graph (entity chips + coverage)
 * and governance statements (annotation hover cards). The selected page's
 * body is fetched lazily from /api/v1/wiki/{path}.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { WikiTemplate } from "@ui/templates/wiki/WikiTemplate";
import { useWorkspaceNameOrFallback } from "@ui/templates/workspace-shell/WorkspaceNameContext";

import { api, toProblem } from "@/lib/api/client";
import type { ExploreGraphResponse } from "@/lib/schemas/graph";
import type { GovernanceResponse } from "@/lib/schemas/governance";
import type { NewChange, ProposalsResponse } from "@/lib/schemas/proposals";
import type { WikiListResponse, WikiPage } from "@/lib/schemas/wiki";

import { useGates } from "../useGates";

// Fallback proposal wiki edits ride on when no OPEN proposal resolves.
const FALLBACK_PROPOSAL = { id: "menu", name: "Menu refresh Q3" };

function WikiContainer() {
  const workspaceName = useWorkspaceNameOrFallback();
  const router = useRouter();
  const gates = useGates();
  const queryClient = useQueryClient();
  // ?page=<path> — deep links from governance doc viewers and entity inspectors.
  const pageParam = useSearchParams().get("page");
  const [activeId, setActiveId] = useState<string | null>(pageParam);

  // Which proposal wiki edits stage onto: the first OPEN one, so this doesn't
  // 409 once "menu" merges. Falls back to a sensible default until it resolves.
  const proposalsQuery = useQuery({
    queryKey: ["proposals"],
    queryFn: () => api<ProposalsResponse>("/api/v1/proposals"),
  });
  const activeProposal =
    proposalsQuery.data?.data.proposals.find((p) => p.status === "open") ??
    FALLBACK_PROPOSAL;

  // Page save / delete / scaffold / new-page stage a PAGE change; the template
  // drives onSuccess/onError so the toast reflects the real POST outcome.
  const stageChange = useMutation({
    mutationFn: (change: NewChange) =>
      api(`/api/v1/proposals/${activeProposal.id}/changes`, {
        method: "POST",
        body: JSON.stringify(change),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["proposals"] }),
  });

  const wikiQuery = useQuery({
    queryKey: ["wiki"],
    queryFn: () => api<WikiListResponse>("/api/v1/wiki"),
  });
  const graphQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
  });
  const governanceQuery = useQuery({
    queryKey: ["governance"],
    queryFn: () => api<GovernanceResponse>("/api/v1/governance"),
  });
  const pageQuery = useQuery({
    queryKey: ["wiki-page", activeId],
    queryFn: () => api<WikiPage>(`/api/v1/wiki/${activeId ?? ""}`),
    enabled: activeId !== null,
  });

  if (wikiQuery.isPending || graphQuery.isPending || governanceQuery.isPending)
    return <LoadingPane label="Loading the wiki" />;
  if (wikiQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(wikiQuery.error)}
        onRetry={() => void wikiQuery.refetch()}
      />
    );
  if (graphQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(graphQuery.error)}
        onRetry={() => void graphQuery.refetch()}
      />
    );
  if (governanceQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(governanceQuery.error)}
        onRetry={() => void governanceQuery.refetch()}
      />
    );

  // Derived lookups: entity chips carry each node's kind color/label; the
  // annotation layer anchors statement quotes back to their exact wording.
  const graph = graphQuery.data.data;
  const entities = graph.nodes.map((n) => ({
    id: n.id,
    label: n.name,
    color: graph.kinds[n.kind].color,
    kindLabel: graph.kinds[n.kind].label,
    iri: n.iri,
  }));
  const statements = governanceQuery.data.data.statements.map((s) => ({
    name: s.name,
    quote: s.quote,
    document: s.document,
    section: s.section,
    rfc: s.rfc,
    shape: s.shape ?? undefined,
  }));

  return (
    <WikiTemplate
      workspaceName={workspaceName}
      gates={gates}
      pages={wikiQuery.data.data.pages}
      sections={wikiQuery.data.data.sections}
      entities={entities}
      statements={statements}
      activeId={activeId}
      page={pageQuery.data?.data}
      pageLoading={pageQuery.isFetching}
      proposalName={activeProposal.name}
      onSelectPage={setActiveId}
      onStageChange={(change, outcome) => {
        stageChange.mutate(change, {
          onSuccess: outcome.onSuccess,
          onError: outcome.onError,
        });
      }}
      onOpenEntity={(id) => {
        router.push(`/explore?select=${encodeURIComponent(id)}`);
      }}
    />
  );
}

export default function WikiPageRoute() {
  // useSearchParams (the ?page= deep link) needs a Suspense boundary to prerender.
  return (
    <Suspense>
      <WikiContainer />
    </Suspense>
  );
}
