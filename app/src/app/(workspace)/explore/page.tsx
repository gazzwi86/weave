"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Explore route container — the reference pattern: fetch the page's BFF
 * slices via the typed client, derive everything displayed (KPI numbers,
 * term badges, wiki rows, the canned ask answer, inferred links) from those
 * responses, and hand it all to the ExploreTemplate. Optimistic node/edge
 * appends from the canvas forms live here; the template only calls back.
 * Loading keeps a ≥500ms spinner dwell so the canvas never flashes mid-build.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import {
  askAnswerFrom,
  inferredEdgesFrom,
  termTipsFrom,
  wikiIndexFrom,
  withStratumColors,
} from "@ui/templates/explore/derive";
import {
  ExploreTemplate,
  type ExploreGraphData,
  type NewEntityInput,
  type NewRelationshipInput,
} from "@ui/templates/explore/ExploreTemplate";
import { aiConfigured, FirstRunTemplate } from "@ui/templates/first-run/FirstRunTemplate";
import { useReportExploreStats } from "@ui/templates/workspace-shell/ExploreStatsBridge";

import { api, toProblem } from "@/lib/api/client";
import type { ExploreGraphResponse, GraphEdge, GraphNode } from "@/lib/schemas/graph";
import type { ModelsConfig } from "@/lib/schemas/models";
import type { GlossaryResponse, NewTerm } from "@/lib/schemas/terms";
import type { WikiListResponse } from "@/lib/schemas/wiki";

import { firstRunSteps } from "../firstRunSteps";

const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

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

/** Place optimistic nodes near the canvas centre, fanned so they don't stack. */
function draftNode(input: NewEntityInput, index: number): GraphNode {
  const id = `draft-${slug(input.name)}`;
  return {
    id,
    iri: `bellbird:${input.kind}/${slug(input.name)}`,
    kind: input.kind as GraphNode["kind"],
    name: input.name,
    x: 620 + (index % 3) * 90,
    y: 400 + Math.floor(index / 3) * 70,
    status: "draft",
    updated: "Just now",
    updatedBy: "You",
    domain: input.domain,
    description: input.description === "" ? undefined : input.description,
    values: input.values,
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
  // ?select=<node id> — entity jumps from other screens land selected, inspector open.
  const selectParam = searchParams.get("select");
  // ?newEntity=/?newRelationship=<token> — the Topbar's New-entity control (and the
  // palette's matching actions) fire these; ExploreTemplate opens the drawer whenever
  // the token changes, including on a fresh mount (see ExploreTemplate.tsx).
  const newEntityToken = searchParams.get("newEntity") ?? undefined;
  const newRelationshipToken = searchParams.get("newRelationship") ?? undefined;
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
  // .SPEC.md §7 connect-key state, shared with Overview's own FirstRunTemplate call.
  const modelsQuery = useQuery({
    queryKey: ["models-config"],
    queryFn: () => api<ModelsConfig>("/api/v1/models-config"),
  });

  // A brand new workspace lands here now that Explore is the default route
  // (not Overview) — without this, "no entities yet" reads as a blank canvas
  // instead of the way in (council review item 22). "Add the first entity by
  // hand" can't route to `/explore` to escape this guard the way Overview's
  // copy of the same step does, so it dismisses this view locally instead.
  const [manualStarted, setManualStarted] = useState(false);

  const [added, setAdded] = useState<{
    nodes: readonly GraphNode[];
    edges: readonly GraphEdge[];
  }>({ nodes: [], edges: [] });
  const [draftedTermIds, setDraftedTermIds] = useState<readonly string[]>([]);
  // "Draft term" on the canvas stages an unconfirmed glossary term via the BFF.
  const draftTerm = useMutation({
    mutationFn: (body: NewTerm) =>
      api("/api/v1/glossary/terms", { method: "POST", body: JSON.stringify(body) }),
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
          entities: graphQuery.data.data.nodes.length + added.nodes.length,
          relations: graphQuery.data.data.edges.length + added.edges.length,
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
        workspaceName="This workspace"
        aiDisabled={
          modelsQuery.data !== undefined && !aiConfigured(modelsQuery.data.data.providers)
        }
        onConnectKey={() => {
          router.push("/settings/models");
        }}
        steps={firstRunSteps({
          push: (href) => {
            router.push(href);
          },
          onManualAction: () => {
            setManualStarted(true);
          },
        })}
      />
    );
  }

  const response = graphQuery.data.data;
  const nodes = [...response.nodes, ...added.nodes];
  const edges = [...response.edges, ...added.edges];
  const graph: ExploreGraphData = {
    strata: withStratumColors(response.strata),
    kinds: response.kinds,
    connectors: response.connectors,
    nodes,
    edges,
  };

  const termTips = {
    ...termTipsFrom(glossaryQuery.data?.data.terms ?? []),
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

  return (
    <ExploreTemplate
      graph={graph}
      versions={response.versions}
      currentVersion={response.currentVersion}
      termTips={termTips}
      wikiPages={wikiIndexFrom(wikiQuery.data?.data.pages ?? [])}
      inferredEdges={inferredEdgesFrom(edges)}
      askAnswer={askAnswerFrom(graph)}
      ready={ready}
      initialSelectedId={
        selectParam !== null && nodes.some((n) => n.id === selectParam)
          ? selectParam
          : undefined
      }
      openNewEntityToken={newEntityToken}
      openNewRelationshipToken={newRelationshipToken}
      onOpenVersions={() => {
        router.push("/versions");
      }}
      onOpenActivityHistory={() => {
        router.push("/activity/history");
      }}
      onOpenWikiPage={(pageId) => {
        router.push(`/wiki?page=${encodeURIComponent(pageId)}`);
      }}
      onCreateEntity={(input) => {
        setAdded((current) => ({
          nodes: [...current.nodes, draftNode(input, current.nodes.length)],
          edges: current.edges,
        }));
      }}
      onCreateRelationship={(input: NewRelationshipInput) => {
        setAdded((current) => ({
          nodes: current.nodes,
          edges: [
            ...current.edges,
            {
              source: input.source,
              target: input.target,
              connector: input.connector as GraphEdge["connector"],
            },
          ],
        }));
      }}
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
