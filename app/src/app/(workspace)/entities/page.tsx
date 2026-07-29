"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Entities route container: the faceted list from /api/v1/entities (SCIM
 * filter + RFC 5988 Link-header pagination — totals come off X-Total-Count,
 * never invented) beside the /api/v1/entities/{id} inspector slice. Kind
 * meta (labels, colors, per-facet counts) derives from the explore-graph
 * slice. Arrives pre-filtered via `?kind=` from the Overview tiles.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { customPropertyRows } from "@ui/templates/explore/customProps";
import { withStratumColors } from "@ui/templates/explore/derive";
import { EntityDrawer } from "@ui/templates/explore/EntityDrawer";
import type { NewEntityInput } from "@ui/templates/explore/types";
import { EntitiesTemplate } from "@ui/templates/entities/EntitiesTemplate";
import type {
  EntitiesFilterChip,
  EntitiesInspector,
  EntityRow,
} from "@ui/templates/entities/EntitiesTemplate";

import { api, toProblem } from "@/lib/api/client";
import { KindIdSchema } from "@/lib/schemas/graph";
import type {
  EntityDetail,
  ExploreGraphResponse,
  GraphNode,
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

/** SCIM-style filter expression for /api/v1/entities (RFC 7644 subset). */
function buildFilter(search: string, kind: KindId | null): string | null {
  const clauses: string[] = [];
  if (kind !== null) clauses.push(`kind eq "${kind}"`);
  const term = search.trim().replaceAll('"', "");
  if (term !== "") clauses.push(`name co "${term}"`);
  return clauses.length > 0 ? clauses.join(" and ") : null;
}

function listUrl(filter: string | null, page: number, perPage: number): string {
  const params = new URLSearchParams();
  if (filter !== null) params.set("filter", filter);
  params.set("page", String(page));
  params.set("perPage", String(perPage));
  return `/api/v1/entities?${params.toString()}`;
}

/** Stratum chips (+ the active stratum's kind chips), counts from the graph. */
function deriveChips(
  graph: ExploreGraphResponse,
  activeStratum: StratumId | null,
  activeKind: KindId | null,
): EntitiesFilterChip[] {
  const chips: EntitiesFilterChip[] = [
    {
      id: "all",
      label: "All",
      active: activeStratum === null && activeKind === null,
      dotColor: "var(--color-accent)",
    },
    ...STRATUM_ORDER.map((stratumId) => ({
      id: `s:${stratumId}`,
      label: graph.strata[stratumId].label,
      active: activeStratum === stratumId,
      dotColor: `var(--color-stratum-${stratumId})`,
      count: graph.nodes.filter((node) => graph.kinds[node.kind].stratum === stratumId)
        .length,
    })),
  ];
  if (activeStratum !== null) {
    chips.push(
      ...(Object.keys(graph.kinds) as KindId[])
        .filter((kindId) => graph.kinds[kindId].stratum === activeStratum)
        .map((kindId) => ({
          id: `k:${kindId}`,
          label: graph.kinds[kindId].label,
          active: activeKind === kindId,
          dotColor: graph.kinds[kindId].color,
          count: graph.nodes.filter((node) => node.kind === kindId).length,
        })),
    );
  }
  return chips;
}

function toEntityRow(node: GraphNode, graph: ExploreGraphResponse): EntityRow {
  const kind = graph.kinds[node.kind];
  return {
    id: node.id,
    name: node.name,
    iri: node.iri,
    kindLabel: kind.label,
    kindColor: kind.color,
    status: node.status,
    steward: node.updatedBy,
    updated: node.updated,
  };
}

const STRATUM_LABEL: Record<StratumId, string> = {
  generics: "Generics",
  triggers: "Triggers",
  technology: "Technology",
  data: "Data",
};

function toInspector(detail: EntityDetail): EntitiesInspector {
  const { entity } = detail;
  return {
    state: "ready",
    detail: {
      id: entity.id,
      name: entity.name,
      kindLabel: detail.kind.label,
      kindColor: detail.kind.color,
      stratumLabel: STRATUM_LABEL[detail.kind.stratum],
      description: entity.description,
      properties: [
        { label: "IRI", value: entity.iri, mono: true },
        { label: "Status", value: entity.status },
        { label: "Domain", value: entity.domain },
        { label: "Updated", value: `${entity.updated} · ${entity.updatedBy}` },
        ...customPropertyRows(detail.kind.properties, entity.values).map(
          ([label, value]) => ({ label, value }),
        ),
      ],
      relations: detail.relations.map((rel, index) => ({
        key: `${rel.entity.id}-${String(index)}`,
        direction: rel.direction,
        connectorLabel: rel.connectorLabel,
        entityId: rel.entity.id,
        entityName: rel.entity.name,
      })),
      terms: detail.terms.map((term) => ({
        term: term.term,
        definition: term.definition,
      })),
      wikiPage: detail.wikiPage,
    },
  };
}

/** Locally-built inspector for a client-only draft (create) — no server slice. */
function draftInspector(node: GraphNode, graph: ExploreGraphResponse): EntitiesInspector {
  const kind = graph.kinds[node.kind];
  return {
    state: "ready",
    detail: {
      id: node.id,
      name: node.name,
      kindLabel: kind.label,
      kindColor: kind.color,
      stratumLabel: STRATUM_LABEL[kind.stratum],
      description: node.description,
      properties: [
        { label: "IRI", value: node.iri, mono: true },
        { label: "Status", value: node.status },
        { label: "Domain", value: node.domain },
        { label: "Updated", value: `${node.updated} · ${node.updatedBy}` },
        ...customPropertyRows(kind.properties, node.values).map(([label, value]) => ({
          label,
          value,
        })),
      ],
      relations: [],
      terms: [],
      wikiPage: null,
    },
  };
}

const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** A GraphNode from the drawer's input — create makes a fresh draft node. */
function draftNodeFromInput(input: NewEntityInput): GraphNode {
  return {
    id: `draft-${slug(input.name)}`,
    iri: `bellbird:${input.kind}/${slug(input.name)}`,
    kind: input.kind as KindId,
    name: input.name,
    x: 0,
    y: 0,
    status: "draft",
    updated: "Just now",
    updatedBy: "You",
    domain: input.domain,
    description: input.description === "" ? undefined : input.description,
    values: input.values,
  };
}

/** Merge a drawer edit onto an existing node — kind may change with the edit. */
function applyEdit(base: GraphNode, input: NewEntityInput): GraphNode {
  return {
    ...base,
    name: input.name,
    kind: input.kind as KindId,
    domain: input.domain,
    description: input.description === "" ? undefined : input.description,
    values: input.values,
  };
}

/** The drawer's prefill shape for edit mode. */
function toInput(node: GraphNode): NewEntityInput {
  return {
    name: node.name,
    kind: node.kind,
    domain: node.domain,
    description: node.description ?? "",
    values: { ...node.values },
  };
}

type DrawerState = { mode: "create" | "edit"; id?: string };

/** Derived list numbers — totals off X-Total-Count, or the stratum slice. */
function deriveList(
  graph: ExploreGraphResponse,
  list: { data: readonly GraphNode[]; total?: number | null },
  opts: {
    stratum: StratumId | null;
    kind: KindId | null;
    stratumOnly: boolean;
    page: number;
  },
): {
  activeStratum: StratumId | null;
  fetched: readonly GraphNode[];
  total: number;
  pageNodes: readonly GraphNode[];
} {
  const activeStratum =
    opts.stratum ?? (opts.kind === null ? null : graph.kinds[opts.kind].stratum);
  const fetched = list.data;
  const scoped = opts.stratumOnly
    ? fetched.filter((node) => graph.kinds[node.kind].stratum === opts.stratum)
    : fetched;
  const total = opts.stratumOnly ? scoped.length : (list.total ?? scoped.length);
  const pageNodes = opts.stratumOnly
    ? scoped.slice((opts.page - 1) * PAGE_SIZE, opts.page * PAGE_SIZE)
    : scoped;
  return { activeStratum, fetched, total, pageNodes };
}

/** Apply a drawer save to the optimistic overlays (mock: no server write). */
function saveDrawerEdit(
  drawer: DrawerState,
  input: NewEntityInput,
  ctx: {
    drafts: readonly GraphNode[];
    fetched: readonly GraphNode[];
    setDrafts: (fn: (ds: readonly GraphNode[]) => readonly GraphNode[]) => void;
    setEdits: (
      fn: (m: ReadonlyMap<string, GraphNode>) => ReadonlyMap<string, GraphNode>,
    ) => void;
    setSelectedId: (id: string) => void;
  },
): void {
  if (drawer.mode === "edit" && drawer.id !== undefined) {
    const id = drawer.id;
    if (ctx.drafts.some((d) => d.id === id)) {
      ctx.setDrafts((ds) => ds.map((d) => (d.id === id ? applyEdit(d, input) : d)));
      return;
    }
    const base = ctx.fetched.find((n) => n.id === id);
    if (base !== undefined)
      ctx.setEdits((m) => new Map(m).set(id, applyEdit(base, input)));
    return;
  }
  const node = draftNodeFromInput(input);
  ctx.setDrafts((ds) => [node, ...ds.filter((d) => d.id !== node.id)]);
  ctx.setSelectedId(node.id);
}

/** Inspector for a server entity, with an optional local edit override applied. */
function useInspector(
  selectedId: string | null,
  override: GraphNode | undefined,
): EntitiesInspector {
  const detailQuery = useQuery({
    queryKey: ["entity", selectedId],
    queryFn: () => api<EntityDetail>(`/api/v1/entities/${selectedId ?? ""}`),
    enabled: selectedId !== null,
  });
  if (selectedId === null) return { state: "empty" };
  if (detailQuery.isPending) return { state: "loading" };
  if (detailQuery.isError)
    return {
      state: "error",
      message: toProblem(detailQuery.error).detail ?? "Entity could not be loaded.",
    };
  const detail = detailQuery.data.data;
  return toInspector(override === undefined ? detail : { ...detail, entity: override });
}

function EntitiesContainer({ initialKind }: Readonly<{ initialKind: KindId | null }>) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [stratum, setStratum] = useState<StratumId | null>(null);
  const [kind, setKind] = useState<KindId | null>(initialKind);
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<DrawerState | null>(null);
  // Optimistic overlays (mock: no POST/PATCH, matching the explore canvas).
  const [drafts, setDrafts] = useState<readonly GraphNode[]>([]);
  const [edits, setEdits] = useState<ReadonlyMap<string, GraphNode>>(new Map());

  const metaQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
  });

  // ponytail: the SCIM subset has no `or`, so a stratum-only facet can't be a
  // server filter — fetch the (small) full set once and slice client-side.
  // Upgrade path: a `stratum` filterable attribute on the entities route.
  const stratumOnly = stratum !== null && kind === null;
  const filter = buildFilter(search, kind);
  const listQuery = useQuery({
    queryKey: ["entities", filter, stratumOnly ? "all" : page],
    queryFn: () =>
      api<GraphNode[]>(
        listUrl(filter, stratumOnly ? 1 : page, stratumOnly ? 100 : PAGE_SIZE),
      ),
  });
  const selectedDraft = drafts.find((d) => d.id === selectedId);
  const editOverride = selectedId === null ? undefined : edits.get(selectedId);
  const apiInspector = useInspector(selectedDraft ? null : selectedId, editOverride);

  if (metaQuery.isPending || listQuery.isPending)
    return <LoadingPane label="Loading the entities" />;
  if (metaQuery.isError || listQuery.isError) {
    const failed = metaQuery.isError ? metaQuery : listQuery;
    return (
      <ErrorPane
        problem={toProblem(failed.error)}
        onRetry={() => void failed.refetch()}
      />
    );
  }

  // Numbers are DERIVED: totals off X-Total-Count (or the stratum slice),
  // facet counts off the graph slice.
  const graph = metaQuery.data.data;
  const { activeStratum, fetched, total, pageNodes } = deriveList(graph, listQuery.data, {
    stratum,
    kind,
    stratumOnly,
    page,
  });

  const onChipToggle = (id: string) => {
    setPage(1);
    if (id === "all") {
      setStratum(null);
      setKind(null);
    } else if (id.startsWith("s:")) {
      setStratum(id.slice(2) as StratumId);
      setKind(null);
    } else {
      const next = id.slice(2) as KindId;
      setStratum(activeStratum);
      setKind((prev) => (prev === next ? null : next));
    }
  };

  // Overlays: edited server rows reflect in place, created drafts sit on top.
  const withEdit = (node: GraphNode): GraphNode => edits.get(node.id) ?? node;
  const rowNodes = [...drafts, ...pageNodes.map(withEdit)];
  const inspector = selectedDraft ? draftInspector(selectedDraft, graph) : apiInspector;

  const currentNode = (id: string): GraphNode | undefined =>
    edits.get(id) ?? drafts.find((d) => d.id === id) ?? fetched.find((n) => n.id === id);

  const handleSave = (input: NewEntityInput) => {
    if (drawer !== null) {
      saveDrawerEdit(drawer, input, {
        drafts,
        fetched,
        setDrafts,
        setEdits,
        setSelectedId,
      });
    }
    setDrawer(null);
  };

  const domains = [...new Set(["Company-wide", ...graph.nodes.map((n) => n.domain)])];
  const editNode = drawer?.id === undefined ? undefined : currentNode(drawer.id);

  return (
    <>
      <EntitiesTemplate
        searchValue={search}
        onSearchChange={(value) => {
          setSearch(value);
          setPage(1);
        }}
        chips={deriveChips(graph, activeStratum, kind)}
        onChipToggle={onChipToggle}
        rows={rowNodes.map((node) => toEntityRow(node, graph))}
        total={total}
        page={page}
        pageSize={PAGE_SIZE}
        onPageChange={setPage}
        selectedId={selectedId}
        onSelectEntity={setSelectedId}
        inspector={inspector}
        onViewOnCanvas={(id) => {
          router.push(`/explore?select=${encodeURIComponent(id)}`);
        }}
        onOpenWiki={(pageId) => {
          router.push(`/wiki/${pageId}`);
        }}
        onNewEntity={() => {
          setDrawer({ mode: "create" });
        }}
        onEditEntity={(id) => {
          setDrawer({ mode: "edit", id });
        }}
      />
      {drawer !== null && (
        <EntityDrawer
          open
          strata={withStratumColors(graph.strata)}
          kinds={graph.kinds}
          domains={domains}
          mode={drawer.mode}
          initial={editNode === undefined ? undefined : toInput(editNode)}
          onClose={() => {
            setDrawer(null);
          }}
          onSave={handleSave}
        />
      )}
    </>
  );
}

function EntitiesFromParams() {
  const params = useSearchParams();
  const parsed = KindIdSchema.safeParse(params.get("kind"));
  const kind = parsed.success ? parsed.data : null;
  // Key by the param so a fresh tile click resets the facet state.
  return <EntitiesContainer key={kind ?? ""} initialKind={kind} />;
}

export default function EntitiesPage() {
  return (
    <Suspense fallback={<LoadingPane label="Loading the entities" />}>
      <EntitiesFromParams />
    </Suspense>
  );
}
