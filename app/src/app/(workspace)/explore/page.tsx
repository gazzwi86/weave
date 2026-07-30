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

import { api, toProblem } from "@/lib/api/client";
import type { ExploreGraphResponse, GraphEdge, GraphNode } from "@/lib/schemas/graph";
import type { GlossaryResponse, NewTerm } from "@/lib/schemas/terms";
import type { WikiListResponse } from "@/lib/schemas/wiki";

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
  // ?select=<node id> — entity jumps from other screens land selected, inspector open.
  const selectParam = useSearchParams().get("select");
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

  if (graphQuery.isPending) return <LoadingPane label="Loading the graph" />;
  if (graphQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(graphQuery.error)}
        onRetry={() => void graphQuery.refetch()}
      />
    );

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

  // Everything displayed is DERIVED: KPI numbers recount the (optimistic)
  // node/edge lists; violations/warnings come from the BFF's SHACL tallies.
  const stats = {
    entities: nodes.length,
    relations: edges.length,
    violations: response.stats.violations,
    warnings: response.stats.warnings,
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
      stats={stats}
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
      onOpenVersions={() => {
        router.push("/versions");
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
