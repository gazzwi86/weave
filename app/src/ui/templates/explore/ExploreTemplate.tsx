"use client";

import { useEffect, useRef, useState, type JSX } from "react";

import { cx } from "@ui/atoms/cx";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { useToast } from "@ui/organisms/feedback/ToastProvider";
import { Graph3D } from "@ui/organisms/graph-canvas/Graph3D";
import { LegendPanel, type PropertyFilter } from "@ui/organisms/graph-canvas/LegendPanel";
import type { CanvasEdge, KindMeta, StratumMeta } from "@ui/organisms/graph-canvas/model";
import { useOpenOnToken } from "@ui/templates/workspace-shell/useOpenOnToken";

import type { Problem } from "@/lib/schemas/common";

import type { Gates } from "../permissions";
import { AskPanel } from "./AskPanel";
import { CanvasDock, type DockPanelId } from "./CanvasDock";
import { EntityDrawer } from "./EntityDrawer";
import { InspectorPanel, type InspectorRelation } from "./InspectorPanel";
import { RelationshipDrawer } from "./RelationshipDrawer";
import type {
  ExploreAskAnswer,
  ExploreGraphData,
  ExploreNode,
  ExploreVersion,
  NewEntityInput,
  NewRelationshipInput,
  WikiRef,
} from "./types";

export type {
  ExploreAskAnswer,
  ExploreGraphData,
  ExploreNode,
  ExploreStats,
  ExploreVersion,
  NewEntityInput,
  NewRelationshipInput,
  WikiRef,
} from "./types";

/**
 * ExploreTemplate — the whole Explore canvas screen: the Graph3D strata view
 * (the only canvas) + legend-as-filter + control dock + strata seg (filters
 * only) + KPI strip + inspector (with its gated "+ Add relationship" entry
 * point) + drawer forms opened from the Topbar's global New menu + the ask
 * bar. Pure presentation: all data and mutation callbacks arrive via props;
 * canvas/filter interaction state lives here, never in the container.
 */
export interface ExploreTemplateProps {
  graph: ExploreGraphData;
  versions: readonly ExploreVersion[];
  currentVersion: string;
  termTips: Readonly<Record<string, string>>;
  wikiPages: Readonly<Record<string, WikiRef>>;
  inferredEdges: readonly CanvasEdge[];
  /** The last real /ask answer — absent until a question has been asked. */
  askAnswer?: ExploreAskAnswer;
  /** True while POST /api/v1/ask is translating and running the question. */
  asking?: boolean;
  /** /ask's honest-empty or could-not-run explanation. */
  askNote?: string;
  /** RFC 9457 problem when the ask request itself failed. */
  askError?: Problem;
  /** Reasons a control may not run — today only `ask` (the no-model-key gate). */
  gates?: Gates;
  onAsk: (question: string) => void;
  /** False while the container loads — gates the empty-canvas notice (Graph3D
   *  owns its own spinner dwell). */
  ready: boolean;
  /** Node pre-selected on mount (the `?select=` deep link) — opens the inspector. */
  initialSelectedId?: string;
  /** Bumped (new distinct value) each time the Topbar's New-entity/New-relationship
   *  control fires — arrives as the `?newEntity=`/`?newRelationship=` query token, so
   *  it also opens the right drawer on a fresh mount, not just while already here. */
  openNewEntityToken?: string;
  openNewRelationshipToken?: string;
  /** The palette's Ask row fires this — arrives as the `?ask=` query token, the
   *  same convention as `openNewEntityToken`/`openNewRelationshipToken` above. */
  askQuestion?: string;
  /** Stages the entity on the drafts proposal; resolves when the POST lands. */
  onCreateEntity: (input: NewEntityInput) => void | Promise<void>;
  onCreateRelationship: (input: NewRelationshipInput) => void | Promise<void>;
  /** Stages the AI draft term; resolves when the POST lands, rejects on failure. */
  onDraftTerm: (nodeId: string) => void | Promise<void>;
  onOpenVersions?: () => void;
  /** Layers panel's "Open provenance trails" row — Activity's PROV-O ledger. */
  onOpenActivityHistory?: () => void;
  onOpenWikiPage?: (pageId: string) => void;
  /** Existing glossary term names, for the inspector's "link existing term" picker. */
  termNames?: readonly string[];
  /** Links the selected node to an existing term (PATCH); resolves when it lands. */
  onLinkExistingTerm?: (nodeId: string, termName: string) => void | Promise<void>;
  /** True on mount = the Glossary "View gaps on canvas" deep link (`?gaps=1`) —
   *  spotlights every node no term describes, the dashed-badge promise, cheaply
   *  reusing the canvas's existing spotlight/lit-node highlight machinery. */
  initialGapsOn?: boolean;
}

/* ponytail: the governance layer is the driver + constraint kinds + their Influences
   edges — ids fixed by the meta-model, so the toggle just reuses grey-out filtering. */
const GOV_KINDS = ["driver", "constraint"];
const GOV_CONNECTOR = "influences";

const FALLBACK_KIND: KindMeta = {
  label: "Entity",
  stratum: "",
  color: "#8a95a8",
  shape: "circle",
};

const toggleIn = (list: readonly string[], id: string): readonly string[] =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

/**
 * LegendPanel's per-row "only" button — toggles, it doesn't just set. Clicking
 * `only` on an already-isolated row clears the hidden list instead of
 * recomputing the identical one, so there's a way back that doesn't also
 * reset stratum focus and property filters like the global reset does.
 */
export function isolateToggle(
  currentHidden: readonly string[],
  allIds: readonly string[],
  id: string,
): readonly string[] {
  const others = allIds.filter((x) => x !== id);
  const alreadyIsolated = others.every((x) => currentHidden.includes(x));
  return alreadyIsolated ? [] : others;
}

/** One Search Around expansion: the lit node ids and the link types that lit them. */
interface SearchAroundState {
  ids: readonly string[];
  labels: readonly string[];
}

/**
 * Add `focusId`'s neighbours through one connector to the lit set — .SPEC.md §5's
 * "Search Around". Cumulative, so expanding from a node lit by a previous hop
 * grows the same set rather than replacing it.
 */
export function expandAround(args: {
  current: SearchAroundState | null;
  focusId: string;
  connector: string;
  connectorLabel: string;
  edges: readonly CanvasEdge[];
}): SearchAroundState {
  const ids = new Set([...(args.current?.ids ?? []), args.focusId]);
  for (const edge of args.edges) {
    if (edge.connector !== args.connector) continue;
    if (edge.source === args.focusId) ids.add(edge.target);
    if (edge.target === args.focusId) ids.add(edge.source);
  }
  return {
    ids: [...ids],
    labels: [...new Set([...(args.current?.labels ?? []), args.connectorLabel])],
  };
}

/**
 * All of Search Around's state and wiring in one hook, so the ExploreTemplate body
 * gains no branches for it — the template function is already the widest in the
 * repo and the CRAP gate is not to be moved.
 */
function useSearchAround(graph: ExploreGraphData): {
  state: SearchAroundState | null;
  summary?: string;
  expand: (focusId: string, connector: string) => void;
  clear: () => void;
} {
  const [state, setState] = useState<SearchAroundState | null>(null);
  return {
    state,
    summary:
      state === null
        ? undefined
        : `${String(state.ids.length)} lit · ${state.labels.join(", ")}`,
    expand: (focusId, connector) => {
      setState((current) =>
        expandAround({
          current,
          focusId,
          connector,
          connectorLabel:
            new Map(Object.entries(graph.connectors)).get(connector)?.label ?? connector,
          edges: graph.edges,
        }),
      );
    },
    clear: () => {
      setState(null);
    },
  };
}

/** The first-run canvas: no entities at all, said deliberately. */
function EmptyCanvasNotice({
  ready,
  nodeCount,
}: Readonly<{ ready: boolean; nodeCount: number }>): JSX.Element | null {
  if (!ready || nodeCount > 0) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-[22] flex items-center justify-center">
      <div className="glass pointer-events-auto max-w-[420px] p-6">
        <EmptyState icon="graph" title="Nothing on the canvas yet">
          This workspace has no entities. Add the first one with “+ New entity”, or let
          Import or Interviews propose some — everything they propose lands as a staged
          change for you to approve.
        </EmptyState>
      </div>
    </div>
  );
}

/**
 * Every legend-as-filter control in one hook. Same reason as `useSearchAround`:
 * these are a dozen one-line setters that would otherwise all be statements inside
 * ExploreTemplate, which is the widest function in the repo and sits right under
 * the CRAP ceiling. Grouping them keeps the ceiling where it is.
 */
function useCanvasFilters(graph: ExploreGraphData) {
  const [hiddenKinds, setHiddenKinds] = useState<readonly string[]>([]);
  const [hiddenConnectors, setHiddenConnectors] = useState<readonly string[]>([]);
  const [stratumFocus, setStratumFocus] = useState("all");
  const [showInferred, setShowInferred] = useState(false);
  const [activeTags, setActiveTags] = useState<readonly string[]>([]);
  const [propertyFilters, setPropertyFilters] = useState<readonly PropertyFilter[]>([]);
  return {
    hiddenKinds,
    hiddenConnectors,
    stratumFocus,
    setStratumFocus,
    showInferred,
    activeTags,
    propertyFilters,
    active:
      hiddenKinds.length > 0 ||
      hiddenConnectors.length > 0 ||
      stratumFocus !== "all" ||
      activeTags.length > 0 ||
      propertyFilters.length > 0,
    /** Spread straight onto LegendPanel. */
    handlers: {
      onToggleKind: (id: string) => {
        setHiddenKinds((list) => toggleIn(list, id));
      },
      onToggleConnector: (id: string) => {
        setHiddenConnectors((list) => toggleIn(list, id));
      },
      // Toggle, not a plain set: a second click on the same row's "only" button
      // undoes the isolate instead of recomputing the identical hidden list, so
      // there's a per-row way back that doesn't also clear stratum focus and
      // property filters like the global reset does.
      onIsolateKind: (id: string) => {
        setHiddenKinds((current) => isolateToggle(current, Object.keys(graph.kinds), id));
      },
      onIsolateConnector: (id: string) => {
        setHiddenConnectors((current) =>
          isolateToggle(current, Object.keys(graph.connectors), id),
        );
      },
      onToggleInferred: () => {
        setShowInferred((on) => !on);
      },
      onToggleTag: (tag: string) => {
        setActiveTags((list) => toggleIn(list, tag));
      },
      onAddPropertyFilter: (filter: PropertyFilter) => {
        setPropertyFilters((list) => [...list, filter]);
      },
      onRemovePropertyFilter: (index: number) => {
        setPropertyFilters((list) => list.filter((_, i) => i !== index));
      },
      onReset: () => {
        setHiddenKinds([]);
        setHiddenConnectors([]);
        setStratumFocus("all");
        setActiveTags([]);
        setPropertyFilters([]);
      },
    },
  };
}

/** Ask answer wins; then Search Around; then the gap highlight; then the impact overlay. */
export function spotlightFor(args: {
  askActive: boolean;
  askAnswer?: ExploreAskAnswer;
  searchAround: SearchAroundState | null;
  gapsOn: boolean;
  gapIds: readonly string[];
  impactOn: boolean;
  selectedId: string | null;
  edges: readonly CanvasEdge[];
}): readonly string[] | null {
  if (args.askActive && args.askAnswer !== undefined) return args.askAnswer.spotlightIds;
  if (args.searchAround !== null) return args.searchAround.ids;
  if (args.gapsOn) return args.gapIds;
  if (!args.impactOn || args.selectedId === null) return null;
  const id = args.selectedId;
  const spot = new Set([id]);
  for (const edge of args.edges) {
    if (edge.source === id) spot.add(edge.target);
    if (edge.target === id) spot.add(edge.source);
  }
  return [...spot];
}

const SEG_BUTTON =
  "flex cursor-pointer items-center gap-[5px] rounded-[7px] border-none bg-transparent px-[9px] py-[5px] text-sm font-semibold transition-colors";
const SEG_ON = "bg-accent-soft text-accent";
const SEG_OFF = "text-text-muted hover:text-text";

function StrataSeg({
  strata,
  value,
  onChange,
}: Readonly<{
  strata: Readonly<Record<string, StratumMeta>>;
  value: string;
  onChange: (id: string) => void;
}>): JSX.Element {
  return (
    <div className="glass absolute top-4 left-1/2 z-[23] flex -translate-x-1/2 items-center gap-0.5 p-[3px]">
      <button
        type="button"
        className={cx(SEG_BUTTON, value === "all" ? SEG_ON : SEG_OFF)}
        onClick={() => {
          onChange("all");
        }}
      >
        All
      </button>
      {Object.entries(strata).map(([id, stratum]) => (
        <button
          key={id}
          type="button"
          title={stratum.description}
          className={cx(SEG_BUTTON, value === id ? SEG_ON : SEG_OFF)}
          onClick={() => {
            onChange(id);
          }}
        >
          <span
            aria-hidden
            className="h-[7px] w-[7px] flex-none rounded-full"
            style={{ background: stratum.color }}
          />
          {stratum.label}
        </button>
      ))}
    </div>
  );
}

function SelectedInspector({
  graph,
  node,
  termTips,
  wikiPages,
  searchAroundSummary,
  onSearchAround,
  onClearSearchAround,
  onClose,
  onSelect,
  onAddRelationship,
  addRelationshipGate,
  onDraftTerm,
  onOpenWikiPage,
  termNames,
  onLinkTerm,
}: Readonly<{
  graph: ExploreGraphData;
  node: ExploreNode;
  termTips: Readonly<Record<string, string>>;
  wikiPages: Readonly<Record<string, WikiRef>>;
  searchAroundSummary?: string;
  onSearchAround: (connector: string) => void;
  onClearSearchAround: () => void;
  onClose: () => void;
  onSelect: (id: string) => void;
  onAddRelationship: () => void;
  addRelationshipGate?: string;
  onDraftTerm: () => void;
  onOpenWikiPage?: (pageId: string) => void;
  termNames: readonly string[];
  onLinkTerm: (termName: string) => void;
}>): JSX.Element {
  const kindMap = new Map(Object.entries(graph.kinds));
  const strataMap = new Map(Object.entries(graph.strata));
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const kind = kindMap.get(node.kind) ?? FALLBACK_KIND;
  const relations: InspectorRelation[] = graph.edges.flatMap((edge) => {
    if (edge.source !== node.id && edge.target !== node.id) return [];
    const direction = edge.source === node.id ? "out" : "in";
    const otherId = direction === "out" ? edge.target : edge.source;
    const other = nodeById.get(otherId);
    if (other === undefined) return [];
    const connectorLabel =
      new Map(Object.entries(graph.connectors)).get(edge.connector)?.label ??
      edge.connector;
    return [
      {
        direction,
        connectorLabel,
        otherId,
        otherName: other.name,
        rationale: edge.rationale,
      },
    ];
  });
  // Link types on this node, counted per connector — the Search Around rows.
  const byConnector = new Map<string, number>();
  for (const edge of graph.edges) {
    if (edge.source !== node.id && edge.target !== node.id) continue;
    byConnector.set(edge.connector, (byConnector.get(edge.connector) ?? 0) + 1);
  }
  const connectorMap = new Map(Object.entries(graph.connectors));
  const linkTypes = [...byConnector].map(([connector, count]) => ({
    connector,
    label: connectorMap.get(connector)?.label ?? connector,
    count,
  }));
  return (
    <InspectorPanel
      node={node}
      kind={kind}
      stratumLabel={strataMap.get(kind.stratum)?.label ?? ""}
      relations={relations}
      linkTypes={linkTypes}
      searchAroundSummary={searchAroundSummary}
      onSearchAround={onSearchAround}
      onClearSearchAround={onClearSearchAround}
      termTip={new Map(Object.entries(termTips)).get(node.id)}
      wikiPage={new Map(Object.entries(wikiPages)).get(node.id)}
      onClose={onClose}
      onSelectOther={onSelect}
      onAddRelationship={onAddRelationship}
      addRelationshipGate={addRelationshipGate}
      onDraftTerm={onDraftTerm}
      onOpenWikiPage={onOpenWikiPage}
      existingTermNames={termNames}
      onLinkTerm={onLinkTerm}
    />
  );
}

export function ExploreTemplate(props: Readonly<ExploreTemplateProps>) {
  const { graph, askAnswer, currentVersion } = props;
  const { toast } = useToast();
  const [selectedId, setSelectedId] = useState<string | null>(
    props.initialSelectedId ?? null,
  );
  const filters = useCanvasFilters(graph);
  const { hiddenKinds, hiddenConnectors, stratumFocus } = filters;
  const { showInferred, activeTags, propertyFilters } = filters;
  const [openPanel, setOpenPanel] = useState<DockPanelId | null>(null);
  const [entityDrawerOpen, setEntityDrawerOpen] = useState(false);
  const [relDrawer, setRelDrawer] = useState<{ open: boolean; source: string }>({
    open: false,
    source: "",
  });
  const searchAround = useSearchAround(graph);
  const [askActive, setAskActive] = useState(false);
  const [govOn, setGovOn] = useState(true);
  const [impactOn, setImpactOn] = useState(false);
  // "View gaps on canvas" deep link (?gaps=1) — cleared like any other spotlight
  // mode by selecting a fresh node (ask > search-around > gaps > impact).
  const [gapsOn, setGapsOn] = useState(props.initialGapsOn ?? false);
  const termTipMap = new Map(Object.entries(props.termTips));
  const gapIds = graph.nodes.filter((n) => !termTipMap.has(n.id)).map((n) => n.id);

  // Governance layer off = the driver/constraint kinds + Influences edges grey out (one mechanism).
  const effHiddenKinds = govOn
    ? hiddenKinds
    : [...new Set([...hiddenKinds, ...GOV_KINDS])];
  const effHiddenConnectors = govOn
    ? hiddenConnectors
    : [...new Set([...hiddenConnectors, GOV_CONNECTOR])];
  const spotlight = spotlightFor({
    askActive,
    askAnswer,
    searchAround: searchAround.state,
    gapsOn,
    gapIds,
    impactOn,
    selectedId,
    edges: graph.edges,
  });
  const selectedNode = graph.nodes.find((n) => n.id === selectedId);
  const domains = [...new Set(["Company-wide", ...graph.nodes.map((n) => n.domain)])];
  const govCount = graph.nodes.filter((n) => GOV_KINDS.includes(n.kind)).length;
  const nodeName = (id: string): string =>
    graph.nodes.find((n) => n.id === id)?.name ?? id;

  // Selecting a node by hand steps out of the gaps overlay — it did its job
  // (got you to the node), and staying on would fight the node's own inspector.
  const selectNode = (id: string | null) => {
    setGapsOn(false);
    setSelectedId(id);
  };

  const handleBadgeClick = (nodeId: string, hasTerm: boolean) => {
    if (hasTerm) {
      selectNode(nodeId);
      return;
    }
    // Toast the real POST outcome — success only once it lands, error toast on a
    // chaos 500, so there's never a false success.
    const name = nodeName(nodeId);
    void Promise.resolve(props.onDraftTerm(nodeId)).then(
      () =>
        toast(
          "success",
          `Draft term “${name}” created — unconfirmed until a steward signs it off.`,
        ),
      () => toast("error", `Couldn't draft the term for “${name}” — please try again.`),
    );
  };
  /**
   * Toast the REAL outcome. "Add to draft" now stages a proposal change over the
   * network (.SPEC.md §4), so a success message before the POST lands would be a
   * lie the very next reload exposes — the same rule `onDraftTerm` already follows.
   */
  const settle = (work: void | Promise<void>, ok: string, failed: string) => {
    void Promise.resolve(work).then(
      () => {
        toast("success", ok);
      },
      () => {
        toast("error", failed);
      },
    );
  };
  const saveEntity = (input: NewEntityInput) => {
    setEntityDrawerOpen(false);
    settle(
      props.onCreateEntity(input),
      `“${input.name}” staged as a draft — it's on the canvas and on the proposal.`,
      `Couldn't stage “${input.name}” — please try again.`,
    );
  };
  const saveRelationship = (input: NewRelationshipInput) => {
    setRelDrawer({ open: false, source: "" });
    const label =
      new Map(Object.entries(graph.connectors)).get(input.connector)?.label ??
      input.connector;
    const sentence = `${nodeName(input.source)} — ${label} → ${nodeName(input.target)}`;
    settle(
      props.onCreateRelationship(input),
      `${sentence} staged as a draft.`,
      `Couldn't stage ${sentence} — please try again.`,
    );
  };
  const openNewEntity = () => {
    setEntityDrawerOpen(true);
  };
  const openNewRelationship = (source: string) => {
    setRelDrawer({ open: true, source });
  };

  // The Topbar's New-entity/New-relationship/Ask controls live outside this
  // component's tree (it moved there in the header refit — see CanvasDock.tsx,
  // Topbar.tsx and CommandPalette.tsx's Ask row), so they reach in via the
  // `?newEntity=`/`?newRelationship=`/`?ask=` query token, same convention as
  // `?select=` above (see useOpenOnToken).
  useOpenOnToken(props.openNewEntityToken, openNewEntity);
  // A ref, not a dependency: the effect only cares about `selectedId` at the
  // moment the token changes (the row selected when the button was clicked),
  // not on every selection change in between — a dep would re-fire the effect
  // (and re-open the drawer) each time the canvas selection moves.
  const selectedIdRef = useRef(selectedId);
  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);
  useOpenOnToken(props.openNewRelationshipToken, () => {
    openNewRelationship(selectedIdRef.current ?? "");
  });
  // The palette's Ask row navigates here with `?ask=` instead of calling a prop
  // directly — same reason as above. A gated (no model key) question toasts the
  // reason rather than silently no-op'ing, since there is no local control left
  // to show a PermissionNote against.
  useOpenOnToken(props.askQuestion, (question) => {
    if (props.gates?.ask !== undefined) {
      toast("info", props.gates.ask);
      return;
    }
    setAskActive(true);
    props.onAsk(question);
  });

  return (
    <main className="relative h-full min-h-0 overflow-hidden">
      {/*
       * Explore is all canvas — no PageHeader, so nothing else supplies the
       * page's h1 and every section heading below it would be a level skip.
       */}
      <h1 className="sr-only">Graph Explorer</h1>
      <Graph3D
        nodes={graph.nodes}
        edges={graph.edges}
        kinds={graph.kinds}
        connectors={graph.connectors}
        strata={graph.strata}
        hiddenKinds={effHiddenKinds}
        hiddenConnectors={effHiddenConnectors}
        activeTags={activeTags}
        stratumFocus={stratumFocus}
        spotlightIds={spotlight}
        inferredEdges={props.inferredEdges}
        showInferred={showInferred}
        selectedId={selectedId}
        onSelect={selectNode}
      />
      <EmptyCanvasNotice ready={props.ready} nodeCount={graph.nodes.length} />
      <CanvasDock
        openPanel={openPanel}
        onTogglePanel={(panel) => {
          setOpenPanel((current) => (current === panel ? null : panel));
        }}
        govOn={govOn}
        govCount={govCount}
        onToggleGov={setGovOn}
        onOpenActivityHistory={props.onOpenActivityHistory}
        impactOn={impactOn}
        onToggleImpact={setImpactOn}
        versions={props.versions}
        onOpenVersions={props.onOpenVersions}
      />
      <StrataSeg
        strata={graph.strata}
        value={stratumFocus}
        onChange={filters.setStratumFocus}
      />
      <LegendPanel
        className="absolute bottom-4 left-4 z-20"
        strata={graph.strata}
        kinds={graph.kinds}
        connectors={graph.connectors}
        nodes={graph.nodes}
        edges={graph.edges}
        hiddenKinds={hiddenKinds}
        hiddenConnectors={hiddenConnectors}
        inferredCount={props.inferredEdges.length}
        showInferred={showInferred}
        activeTags={activeTags}
        propertyFilters={propertyFilters}
        resetVisible={filters.active}
        meta={`${String(Object.keys(graph.kinds).length)} types · published ${currentVersion}`}
        {...filters.handlers}
      />
      {selectedNode !== undefined && (
        <SelectedInspector
          graph={graph}
          node={selectedNode}
          termTips={props.termTips}
          wikiPages={props.wikiPages}
          searchAroundSummary={searchAround.summary}
          onSearchAround={(connector) => {
            searchAround.expand(selectedNode.id, connector);
          }}
          onClearSearchAround={searchAround.clear}
          onClose={() => {
            selectNode(null);
          }}
          onSelect={selectNode}
          onAddRelationship={() => {
            openNewRelationship(selectedNode.id);
          }}
          addRelationshipGate={props.gates?.stage}
          termNames={props.termNames ?? []}
          onLinkTerm={(termName) => {
            const name = nodeName(selectedNode.id);
            settle(
              props.onLinkExistingTerm?.(selectedNode.id, termName),
              `“${name}” linked to “${termName}”.`,
              `Couldn't link “${name}” to “${termName}” — please try again.`,
            );
          }}
          onDraftTerm={() => {
            handleBadgeClick(selectedNode.id, false);
          }}
          onOpenWikiPage={props.onOpenWikiPage}
        />
      )}
      <AskPanel
        answer={askAnswer}
        active={askActive}
        asking={props.asking}
        note={props.askNote}
        error={props.askError}
        currentVersion={currentVersion}
        onClear={() => {
          setAskActive(false);
        }}
      />
      {entityDrawerOpen && (
        <EntityDrawer
          open
          strata={graph.strata}
          kinds={graph.kinds}
          domains={domains}
          allTags={[...new Set(graph.nodes.flatMap((n) => n.tags ?? []))]}
          onClose={() => {
            setEntityDrawerOpen(false);
          }}
          onSave={saveEntity}
        />
      )}
      {relDrawer.open && (
        <RelationshipDrawer
          open
          nodes={graph.nodes}
          strata={graph.strata}
          kinds={graph.kinds}
          connectors={graph.connectors}
          initialSource={relDrawer.source}
          onClose={() => {
            setRelDrawer({ open: false, source: "" });
          }}
          onSave={saveRelationship}
        />
      )}
    </main>
  );
}
