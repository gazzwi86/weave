"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Types route container: one query against the explore-graph slice; the 17
 * built-in types (per-kind entity counts derived from nodes) and the
 * connector types (in-graph counts derived from edges) with stratum facet +
 * search state held here.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { TypesTemplate } from "@ui/templates/types/TypesTemplate";
import type {
  ConnectorRow,
  TypeRow,
  TypesFilterChip,
} from "@ui/templates/types/TypesTemplate";

import { api, toProblem } from "@/lib/api/client";
import type {
  ConnectorId,
  ExploreGraphResponse,
  KindId,
  StratumId,
} from "@/lib/schemas/graph";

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
        count: graph.nodes.filter((node) => node.kind === kindId).length,
        // ponytail: schema has no ext flag yet — all shipped kinds are Built-in
        // (wave-7: no faked 18th kind; flip to "custom" when the flag lands).
        origin: "built-in" as const,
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

export default function TypesPage() {
  const [search, setSearch] = useState("");
  const [stratum, setStratum] = useState<StratumId | null>(null);
  const [page, setPage] = useState(1);

  const graphQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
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
    />
  );
}
