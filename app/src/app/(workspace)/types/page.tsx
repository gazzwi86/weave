"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Types route container: one query against the explore-graph slice; the 17
 * built-in types (per-kind entity counts derived from nodes) and the
 * connector types (in-graph counts derived from edges) with stratum facet +
 * search state held here. useSearchParams (the ?newType= token) needs a
 * Suspense boundary to prerender.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { TypesTemplate } from "@ui/templates/types/TypesTemplate";
import type {
  ConnectorRow,
  TypeDeleteResolution,
  TypeRow,
  TypesFilterChip,
} from "@ui/templates/types/TypesTemplate";
import type { TypeDraft } from "@ui/templates/types/TypeFormDrawer";

import { api, toProblem } from "@/lib/api/client";
import type {
  ConnectorId,
  ExploreGraphResponse,
  KindId,
  SolidId,
  StratumId,
} from "@/lib/schemas/graph";
import type { ProposalChange } from "@/lib/schemas/proposals";
import type { NewType } from "@/lib/schemas/types";

import { useGates } from "../useGates";

const PAGE_SIZE = 20;
const STRATUM_ORDER: readonly StratumId[] = [
  "generics",
  "triggers",
  "technology",
  "data",
];

/** Kinds of the picked stratum (or all) as rows, counts derived from nodes. */
function deriveTypeRows(
  graph: ExploreGraphResponse,
  stratum: StratumId | null,
): TypeRow[] {
  const strata = stratum === null ? STRATUM_ORDER : [stratum];
  return strata.flatMap((stratumId) =>
    (Object.keys(graph.kinds) as KindId[])
      .filter((kindId) => graph.kinds[kindId].stratum === stratumId)
      .map((kindId) => ({
        id: kindId,
        label: graph.kinds[kindId].label,
        color: graph.kinds[kindId].color,
        stratumLabel: graph.strata[stratumId].label,
        stratumColor: `var(--color-stratum-${stratumId})`,
        description: graph.kinds[kindId].description,
        solid: graph.kinds[kindId].solid,
        properties: graph.kinds[kindId].properties ?? [],
        count: graph.nodes.filter((node) => node.kind === kindId).length,
        origin:
          graph.kinds[kindId].custom === true
            ? ("custom" as const)
            : ("built-in" as const),
      })),
  );
}

/** Connector rows with in-graph counts derived from the edges. */
function deriveConnectorRows(graph: ExploreGraphResponse): ConnectorRow[] {
  return (Object.keys(graph.connectors) as ConnectorId[]).map((connectorId) => ({
    id: connectorId,
    label: graph.connectors[connectorId].label,
    description: graph.connectors[connectorId].description,
    dash: graph.connectors[connectorId].dash,
    markerStart: graph.connectors[connectorId].markerStart,
    markerEnd: graph.connectors[connectorId].markerEnd,
    weight: graph.connectors[connectorId].weight,
    count: graph.edges.filter((edge) => edge.connector === connectorId).length,
  }));
}

function matchesSearch(query: string, ...haystacks: string[]): boolean {
  return query === "" || haystacks.some((text) => text.toLowerCase().includes(query));
}

function strataChips(
  graph: ExploreGraphResponse,
  active: StratumId | null,
): TypesFilterChip[] {
  return [
    {
      id: "all",
      label: "All",
      active: active === null,
      dotColor: "var(--color-accent)",
    },
    ...STRATUM_ORDER.map((stratumId) => ({
      id: stratumId,
      label: graph.strata[stratumId].label,
      active: active === stratumId,
      dotColor: `var(--color-stratum-${stratumId})`,
    })),
  ];
}

function TypesContainer() {
  const gates = useGates();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const newTypeToken = searchParams.get("newType") ?? undefined;
  // `?select=<kindId>` — the command palette's "<kind> — in Types" row
  // (paletteItems.ts's kind-page: rows). Highlights + scrolls to that type's
  // row (DataTable.tsx's selectedKey scroll); all 17 built-in kinds fit on
  // one page so pagination is a non-issue here.
  const selectTypeId = searchParams.get("select") ?? undefined;
  const [search, setSearch] = useState("");
  const [stratum, setStratum] = useState<StratumId | null>(null);
  const [page, setPage] = useState(1);

  const graphQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
  });
  const invalidateGraph = () =>
    void queryClient.invalidateQueries({ queryKey: ["explore-graph"] });
  // Every mutation now stages a `ProposalChange` (decision 7B) instead of writing a
  // live `TypeRecord` — the graph slice only reflects it once a human merges the
  // proposal, same as an entity draft. Still invalidates the graph query: harmless
  // when nothing merged yet, correct once something has.
  const createType = useMutation({
    mutationFn: (body: NewType) =>
      api<ProposalChange>("/api/v1/types", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: invalidateGraph,
  });
  const extendType = useMutation({
    mutationFn: ({
      id,
      properties,
    }: {
      id: string;
      properties: TypeDraft["properties"];
    }) =>
      api<ProposalChange>(`/api/v1/types/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ properties }),
      }),
    onSuccess: invalidateGraph,
  });
  const updateType = useMutation({
    mutationFn: ({ id, draft }: { id: string; draft: TypeDraft }) =>
      api<ProposalChange>(`/api/v1/types/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          label: draft.name,
          stratum: draft.stratum,
          solid: draft.solid,
          description: draft.description,
          properties: draft.properties,
        }),
      }),
    onSuccess: invalidateGraph,
  });
  const deleteType = useMutation({
    mutationFn: ({ id, resolution }: { id: string; resolution: TypeDeleteResolution }) =>
      api<ProposalChange>(`/api/v1/types/${encodeURIComponent(id)}`, {
        method: "DELETE",
        body: JSON.stringify(resolution),
      }),
    onSuccess: invalidateGraph,
  });

  if (graphQuery.isPending) return <LoadingPane label="Loading the types" />;
  if (graphQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(graphQuery.error)}
        onRetry={() => void graphQuery.refetch()}
      />
    );

  // Binding rule: every displayed number is DERIVED from the graph slice.
  const graph = graphQuery.data.data;
  const query = search.trim().toLowerCase();
  const typeRows = deriveTypeRows(graph, stratum).filter((row) =>
    matchesSearch(query, row.label, row.description),
  );
  const connectorRows = deriveConnectorRows(graph).filter((row) =>
    matchesSearch(query, row.label, row.description),
  );

  return (
    <TypesTemplate
      gates={gates}
      kindCount={Object.keys(graph.kinds).length}
      connectorCount={Object.keys(graph.connectors).length}
      searchValue={search}
      onSearchChange={(value) => {
        setSearch(value);
        setPage(1);
      }}
      strataChips={strataChips(graph, stratum)}
      onStratumToggle={(id) => {
        setStratum(id === "all" ? null : (id as StratumId));
        setPage(1);
      }}
      typeRows={typeRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)}
      typeTotal={typeRows.length}
      page={page}
      pageSize={PAGE_SIZE}
      onPageChange={setPage}
      connectorRows={connectorRows}
      openNewTypeToken={newTypeToken}
      selectTypeId={selectTypeId}
      onCreateType={(draft) =>
        createType
          .mutateAsync({
            label: draft.name,
            stratum: draft.stratum as StratumId,
            solid: draft.solid as SolidId,
            description: draft.description,
            properties: draft.properties,
          })
          .then(() => undefined)
      }
      onExtendType={(typeId, draft) =>
        extendType
          .mutateAsync({ id: typeId, properties: draft.properties })
          .then(() => undefined)
      }
      onUpdateType={(typeId, draft) =>
        updateType.mutateAsync({ id: typeId, draft }).then(() => undefined)
      }
      onDeleteType={(typeId, resolution) =>
        deleteType.mutateAsync({ id: typeId, resolution }).then(() => undefined)
      }
      entitiesOfType={(typeId) =>
        graph.nodes
          .filter((node) => node.kind === typeId)
          .map((node) => ({ id: node.id, name: node.name }))
      }
      reassignOptions={(typeId) =>
        (Object.keys(graph.kinds) as KindId[])
          .filter((id) => id !== typeId)
          .map((id) => ({ id, label: graph.kinds[id].label }))
      }
    />
  );
}

export default function TypesPage() {
  return (
    <Suspense>
      <TypesContainer />
    </Suspense>
  );
}
