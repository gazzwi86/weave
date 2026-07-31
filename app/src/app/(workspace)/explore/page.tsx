"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Explore route container — the reference pattern: fetch the page's BFF
 * slices via the typed client, derive everything displayed (KPI numbers,
 * term badges, wiki rows, the ask answer, inferred links) from those
 * responses, and hand it all to the ExploreTemplate. The template only calls back.
 * Loading keeps a ≥500ms spinner dwell so the canvas never flashes mid-build.
 *
 * DRAFTS ARE NOT PAGE STATE. "Add to draft" stages a proposal change and the
 * canvas reads the staged-but-unmerged ones back (`useCanvasDrafts`), so a
 * reload keeps them — .SPEC.md §4's one mutation grammar, not a second store.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import {
  askAnswerFromResult,
  inferredEdgesFrom,
  termTipsFrom,
  wikiIndexFrom,
  withStratumColors,
} from "@ui/templates/explore/derive";
import {
  ExploreTemplate,
  type ExploreGraphData,
} from "@ui/templates/explore/ExploreTemplate";
import { FirstRunTemplate } from "@ui/templates/first-run/FirstRunTemplate";
import { withKeyGate } from "@ui/templates/permissions";
import { useReportExploreStats } from "@ui/templates/workspace-shell/ExploreStatsBridge";
import { useWorkspaceNameOrFallback } from "@ui/templates/workspace-shell/WorkspaceNameContext";

import { api, toProblem } from "@/lib/api/client";
import type { AskResponse } from "@/lib/schemas/ask";
import type { ExploreGraphResponse, GraphNode } from "@/lib/schemas/graph";
import type { GlossaryResponse, NewTerm, Term, UpdateTerm } from "@/lib/schemas/terms";
import type { WikiListResponse } from "@/lib/schemas/wiki";

import { firstRunSteps } from "../firstRunSteps";
import { useCanvasDrafts } from "../useCanvasDrafts";
import { useAiKeyMissing, useGates } from "../useGates";

const SPINNER_DWELL_MS = 500;

/** ≥500ms spinner dwell after data lands, so the canvas fades in settled. */
function useMinDwellReady(hasData: boolean): boolean {
  const t0 = useRef<number | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    t0.current ??= Date.now(); // first effect run ≈ mount
    if (!hasData) return;
    const remaining = Math.max(0, SPINNER_DWELL_MS - (Date.now() - t0.current));
    const timer = setTimeout(() => {
      setReady(true);
    }, remaining);
    return () => {
      clearTimeout(timer);
    };
  }, [hasData]);
  return ready;
}

/** The connector's display label, for the sentence a staged relationship carries. */
function connectorLabel(
  connectors: ExploreGraphResponse["connectors"],
  id: string,
): string {
  return new Map(Object.entries(connectors)).get(id)?.label ?? id;
}

/**
 * The four ask props, off the /ask mutation. A module function, not four
 * expressions in the container: the container is already at the complexity
 * ceiling and the ceiling is not to be moved (.SPEC.md §11).
 */
function askProps(
  ask: {
    data?: { data: AskResponse };
    isPending: boolean;
    isError: boolean;
    error: unknown;
  },
  graph: ExploreGraphData,
) {
  return {
    askAnswer:
      ask.data === undefined ? undefined : askAnswerFromResult(ask.data.data, graph),
    asking: ask.isPending,
    askNote: ask.data?.data.note,
    askError: ask.isError ? toProblem(ask.error) : undefined,
  };
}

/**
 * Inspector's "link existing term" picker — PATCH body: the chosen term's
 * full current fields (never a sparse patch — UpdateTermSchema defaults
 * would wipe anything omitted) with the node id appended to `entities`.
 * A module function for the same reason askProps/draftTermBody are: the
 * container is already at the complexity ceiling (.SPEC.md §11).
 */
function linkTermBody(current: Term, nodeId: string): UpdateTerm {
  return {
    definition: current.definition,
    aka: current.aka,
    broader: current.broader,
    narrower: current.narrower,
    related: current.related,
    entities: current.entities.includes(nodeId)
      ? current.entities
      : [...current.entities, nodeId],
  };
}

/** The `?select=` deep link, honored only when it names a real node. */
function initialSelectedIdFor(
  selectParam: string | null,
  nodes: readonly GraphNode[],
): string | undefined {
  return selectParam !== null && nodes.some((n) => n.id === selectParam)
    ? selectParam
    : undefined;
}

/**
 * nodeId → tooltip: published terms plus this session's AI-drafted-but-
 * unconfirmed ones. Pulled out of the container for the same complexity-
 * budget reason as the other module functions on this page.
 */
function termTipsForExplore(
  glossaryTerms: GlossaryResponse["terms"],
  draftedTermIds: readonly string[],
  nodes: readonly GraphNode[],
): Record<string, string> {
  return {
    ...termTipsFrom(glossaryTerms),
    ...Object.fromEntries(
      draftedTermIds.map((id) => {
        const name = nodes.find((n) => n.id === id)?.name ?? id;
        return [
          id,
          `Defined as: ${name} (unconfirmed) — drafted by AI from the entity and its relationships; review before publishing.`,
        ];
      }),
    ),
  };
}

/** An AI-drafted (unconfirmed) glossary term for a graph node — POST body. */
function draftTermBody(node: GraphNode): NewTerm {
  return {
    term: node.name,
    // `||` not `??`: an empty-string description would fail NewTermSchema's .min(1).
    definition:
      node.description ||
      `${node.name} — AI-drafted from the entity and its relationships; review before publishing.`,
    aka: [],
    broader: "",
    narrower: [],
    related: [],
    entities: [node.id],
  };
}

function ExploreContainer() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const workspaceName = useWorkspaceNameOrFallback();
  // ?select=<node id> — entity jumps from other screens land selected, inspector open.
  const selectParam = searchParams.get("select");
  // ?newEntity=/?newRelationship=<token> — the Topbar's New-entity control (and the
  // palette's matching actions) fire these; ExploreTemplate opens the drawer whenever
  // the token changes, including on a fresh mount (see ExploreTemplate.tsx).
  const newEntityToken = searchParams.get("newEntity") ?? undefined;
  const newRelationshipToken = searchParams.get("newRelationship") ?? undefined;
  // ?gaps=1 — the Glossary "View gaps on canvas" deep link.
  const gapsParam = searchParams.get("gaps") === "1";
  const graphQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
  });
  // Secondary slices degrade gracefully (chaos!): no glossary → dashed badges,
  // no wiki → no wiki rows. Only the graph itself gates the page.
  const glossaryQuery = useQuery({
    queryKey: ["glossary"],
    queryFn: () => api<GlossaryResponse>("/api/v1/glossary"),
  });
  const wikiQuery = useQuery({
    queryKey: ["wiki"],
    queryFn: () => api<WikiListResponse>("/api/v1/wiki"),
  });
  // .SPEC.md §7 connect-key state + role gates, same hooks Overview's own
  // FirstRunTemplate call uses.
  const gates = useGates();
  const keyMissing = useAiKeyMissing();

  // A brand new workspace lands here now that Explore is the default route
  // (not Overview) — without this, "no entities yet" reads as a blank canvas
  // instead of the way in (council review item 22). "Add the first entity by
  // hand" can't route to `/explore` to escape this guard the way Overview's
  // copy of the same step does, so it dismisses this view locally instead.
  const [manualStarted, setManualStarted] = useState(false);

  // Canvas drafts: staged proposal changes, read back off the proposal (§4).
  const { drafts, stageEntity, stageRelationship } = useCanvasDrafts(
    graphQuery.data?.data.nodes,
  );
  // NL→SPARQL for the canvas ask pill — the same route /ask uses.
  const ask = useMutation({
    mutationFn: (question: string) =>
      api<AskResponse>("/api/v1/ask", {
        method: "POST",
        body: JSON.stringify({ question }),
      }),
  });
  const [draftedTermIds, setDraftedTermIds] = useState<readonly string[]>([]);
  // "Draft term" on the canvas stages an unconfirmed glossary term via the BFF.
  const draftTerm = useMutation({
    mutationFn: (body: NewTerm) =>
      api("/api/v1/glossary/terms", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["glossary"] }),
  });
  const linkTerm = useMutation({
    mutationFn: ({ nodeId, termName }: { nodeId: string; termName: string }) => {
      const current = (glossaryQuery.data?.data.terms ?? []).find(
        (t) => t.term === termName,
      );
      if (current === undefined)
        return Promise.reject(new Error(`No term named ${termName}`));
      return api(`/api/v1/glossary/terms/${encodeURIComponent(termName)}`, {
        method: "PATCH",
        body: JSON.stringify(linkTermBody(current, nodeId)),
      });
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["glossary"] }),
  });
  const ready = useMinDwellReady(graphQuery.data !== undefined);

  const rollbackDraft = (nodeId: string): void => {
    setDraftedTermIds((ids) => ids.filter((id) => id !== nodeId));
  };

  // Reported up to the Topbar (a sibling of this route, not a descendant — see
  // ExploreStatsBridge.tsx) unconditionally, so it clears itself while loading/erroring
  // too rather than showing stale numbers from a previous visit.
  useReportExploreStats(
    graphQuery.data
      ? {
          entities: graphQuery.data.data.nodes.length + drafts.nodes.length,
          relations: graphQuery.data.data.edges.length + drafts.edges.length,
          violations: graphQuery.data.data.stats.violations,
          warnings: graphQuery.data.data.stats.warnings,
        }
      : undefined,
  );

  if (graphQuery.isPending) return <LoadingPane label="Loading the graph" />;
  if (graphQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(graphQuery.error)}
        onRetry={() => void graphQuery.refetch()}
      />
    );

  if (graphQuery.data.data.stats.entities === 0 && !manualStarted) {
    return (
      <FirstRunTemplate
        workspaceName={workspaceName}
        aiDisabled={keyMissing === true}
        onConnectKey={() => {
          router.push("/settings/models");
        }}
        steps={firstRunSteps({
          push: (href) => {
            router.push(href);
          },
          gates,
          keyMissing,
          onManualAction: () => {
            setManualStarted(true);
          },
        })}
      />
    );
  }

  const response = graphQuery.data.data;
  const nodes: GraphNode[] = [...response.nodes, ...drafts.nodes];
  const edges = [...response.edges, ...drafts.edges];
  const graph: ExploreGraphData = {
    strata: withStratumColors(response.strata),
    kinds: response.kinds,
    connectors: response.connectors,
    nodes,
    edges,
  };

  const termTips = termTipsForExplore(
    glossaryQuery.data?.data.terms ?? [],
    draftedTermIds,
    nodes,
  );

  return (
    <ExploreTemplate
      graph={graph}
      versions={response.versions}
      currentVersion={response.currentVersion}
      termTips={termTips}
      wikiPages={wikiIndexFrom(wikiQuery.data?.data.pages ?? [])}
      inferredEdges={inferredEdgesFrom(edges)}
      {...askProps(ask, graph)}
      // Role never blocks a read (permissions.ts), so this is the no-key reason —
      // the same merge /ask's own container does, not a second degraded state.
      gates={withKeyGate(gates, "ask", keyMissing)}
      onAsk={(question) => {
        ask.mutate(question);
      }}
      ready={ready}
      initialSelectedId={initialSelectedIdFor(selectParam, nodes)}
      openNewEntityToken={newEntityToken}
      openNewRelationshipToken={newRelationshipToken}
      initialGapsOn={gapsParam}
      termNames={(glossaryQuery.data?.data.terms ?? []).map((t) => t.term)}
      onLinkExistingTerm={(nodeId, termName) =>
        linkTerm.mutateAsync({ nodeId, termName }).then(() => undefined)
      }
      onOpenVersions={() => {
        router.push("/versions");
      }}
      onOpenActivityHistory={() => {
        router.push("/activity/history");
      }}
      onOpenWikiPage={(pageId) => {
        router.push(`/wiki?page=${encodeURIComponent(pageId)}`);
      }}
      onCreateEntity={stageEntity}
      onCreateRelationship={(input) =>
        stageRelationship(
          input,
          nodes,
          connectorLabel(response.connectors, input.connector),
        )
      }
      onDraftTerm={(nodeId) => {
        setDraftedTermIds((ids) => (ids.includes(nodeId) ? ids : [...ids, nodeId]));
        const node = nodes.find((n) => n.id === nodeId);
        if (node === undefined) return Promise.resolve();
        // Return the POST promise so the template can toast the *real* outcome.
        // On failure, roll back the optimistic tip so there's no false success.
        return draftTerm.mutateAsync(draftTermBody(node)).then(
          () => undefined,
          (error: unknown) => {
            rollbackDraft(nodeId);
            throw error;
          },
        );
      }}
    />
  );
}

export default function ExplorePage() {
  // useSearchParams (the ?select= deep link) needs a Suspense boundary to prerender.
  return (
    <Suspense>
      <ExploreContainer />
    </Suspense>
  );
}
