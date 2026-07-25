"use client";

import { useState, type JSX } from "react";

import { cx } from "@ui/atoms/cx";
import { useToast } from "@ui/organisms/feedback/ToastProvider";
import { Graph3D } from "@ui/organisms/graph-canvas/Graph3D";
import { GraphCanvas } from "@ui/organisms/graph-canvas/GraphCanvas";
import { LegendPanel, type PropertyFilter } from "@ui/organisms/graph-canvas/LegendPanel";
import {
  clampZoom,
  type CanvasEdge,
  type KindMeta,
  type StratumMeta,
} from "@ui/organisms/graph-canvas/model";

import { AskPanel } from "./AskPanel";
import { CanvasDock, type DockPanelId } from "./CanvasDock";
import { EntityDrawer } from "./EntityDrawer";
import { InspectorPanel, type InspectorRelation } from "./InspectorPanel";
import { RelationshipDrawer } from "./RelationshipDrawer";
import type {
  ExploreAskAnswer,
  ExploreGraphData,
  ExploreNode,
  ExploreStats,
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
 * ExploreTemplate — the whole Explore canvas screen: GraphCanvas + legend-as-
 * filter + control dock + strata seg (filters only) + 2D|3D view pill (3D
 * swaps in the Graph3D WebGL strata view) + KPI strip + inspector + New-entity split
 * button with drawer forms + the ask bar. Pure presentation: all data and
 * mutation callbacks arrive via props; canvas/filter interaction state lives
 * here, never in the container.
 */
export interface ExploreTemplateProps {
  graph: ExploreGraphData;
  versions: readonly ExploreVersion[];
  currentVersion: string;
  stats: ExploreStats;
  termTips: Readonly<Record<string, string>>;
  wikiPages: Readonly<Record<string, WikiRef>>;
  inferredEdges: readonly CanvasEdge[];
  askAnswer: ExploreAskAnswer;
  /** False while the container's ≥500ms spinner dwell runs; true fades the canvas in. */
  ready: boolean;
  /** Node pre-selected on mount (the `?select=` deep link) — opens the inspector. */
  initialSelectedId?: string;
  onCreateEntity: (input: NewEntityInput) => void;
  onCreateRelationship: (input: NewRelationshipInput) => void;
  /** Stages the AI draft term; resolves when the POST lands, rejects on failure. */
  onDraftTerm: (nodeId: string) => void | Promise<void>;
  onOpenVersions?: () => void;
  onOpenWikiPage?: (pageId: string) => void;
}

/* ponytail: the governance layer is the Driver kind + its Influences edges —
   ids fixed by the meta-model, so the toggle just reuses grey-out filtering. */
const GOV_KIND = "constraint";
const GOV_CONNECTOR = "influences";

const FALLBACK_KIND: KindMeta = {
  label: "Entity",
  stratum: "",
  color: "#8a95a8",
  shape: "circle",
};

const toggleIn = (list: readonly string[], id: string): readonly string[] =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

/** Ask answer wins; otherwise the impact overlay spots the selection's neighbourhood. */
function spotlightFor(args: {
  askActive: boolean;
  askAnswer: ExploreAskAnswer;
  impactOn: boolean;
  selectedId: string | null;
  edges: readonly CanvasEdge[];
}): readonly string[] | null {
  if (args.askActive) return args.askAnswer.spotlightIds;
  if (!args.impactOn || args.selectedId === null) return null;
  const id = args.selectedId;
  const spot = new Set([id]);
  for (const edge of args.edges) {
    if (edge.source === id) spot.add(edge.target);
    if (edge.target === id) spot.add(edge.source);
  }
  return [...spot];
}

function KpiStrip({
  stats,
  currentVersion,
}: Readonly<{ stats: ExploreStats; currentVersion: string }>): JSX.Element {
  const cells = [
    {
      value: String(stats.entities),
      label: "entities",
      title: "Everything modelled — one for each real thing in the business.",
    },
    {
      value: String(stats.relations),
      label: "relations",
      title: "The typed links between entities — who owns what, what serves what.",
    },
    {
      value: String(stats.violations),
      label: "violations",
      tone: "text-danger",
      title: "Entities currently breaking a rule — see Governance for which and why.",
    },
    {
      value: currentVersion,
      label: "published",
      title: "The frozen version answers are grounded in — edits stay on a draft until published.",
    },
  ];
  return (
    <div className="glass absolute top-4 right-4 z-20 flex p-0.5">
      {cells.map((cell) => (
        <div
          key={cell.label}
          title={cell.title}
          className="border-r border-border-soft px-3.5 py-2 text-center last:border-r-0"
        >
          <div className={cx("font-mono text-[15px] font-semibold", cell.tone)}>
            {cell.value}
          </div>
          <div className="mt-px text-2xs tracking-[.04em] text-text-subtle uppercase">
            {cell.label}
          </div>
        </div>
      ))}
    </div>
  );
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

/** 2D|3D lives apart from the strata seg (views ≠ filters); strata filter drives both. */
function ViewSeg({
  view,
  onChange,
}: Readonly<{ view: "2d" | "3d"; onChange: (view: "2d" | "3d") => void }>): JSX.Element {
  return (
    <div className="glass absolute right-4 bottom-[124px] z-[21] flex w-[160px] items-center gap-0.5 p-[3px]">
      <span className="px-[7px] pr-1 text-2xs font-semibold tracking-[.07em] text-text-subtle uppercase">
        View
      </span>
      <button
        type="button"
        className={cx(SEG_BUTTON, view === "2d" ? SEG_ON : SEG_OFF, "flex-1 justify-center")}
        title="Flat whiteboard — drag nodes and edit detail"
        onClick={() => {
          onChange("2d");
        }}
      >
        2D
      </button>
      <button
        type="button"
        className={cx(SEG_BUTTON, view === "3d" ? SEG_ON : SEG_OFF, "flex-1 justify-center")}
        title="Fly the four strata as 3D layers · drag to orbit"
        onClick={() => {
          onChange("3d");
        }}
      >
        3D
      </button>
    </div>
  );
}

/**
 * The canvas swap lives here so ExploreTemplate carries the props, not the branch.
 * `selectedId`/inspector-open state is owned by ExploreTemplate, not by GraphCanvas
 * or Graph3D — switching 2D↔3D swaps which component renders but never remounts
 * the selection state, so a selected node (and an open inspector) survives the
 * view switch in both directions.
 */
function CanvasView({
  view,
  graph,
  hiddenKinds,
  hiddenConnectors,
  stratumFocus,
  spotlight,
  inferredEdges,
  showInferred,
  showEdgeLabels,
  selectedId,
  onSelect,
  termTips,
  onBadgeClick,
  zoom,
  onZoomChange,
  ready,
}: Readonly<{
  view: "2d" | "3d";
  graph: ExploreGraphData;
  hiddenKinds: readonly string[];
  hiddenConnectors: readonly string[];
  stratumFocus: string;
  spotlight: readonly string[] | null;
  inferredEdges: readonly CanvasEdge[];
  showInferred: boolean;
  showEdgeLabels: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  termTips: Readonly<Record<string, string>>;
  onBadgeClick: (nodeId: string, hasTerm: boolean) => void;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  ready: boolean;
}>): JSX.Element {
  if (view === "3d") {
    return (
      <Graph3D
        nodes={graph.nodes}
        edges={graph.edges}
        kinds={graph.kinds}
        connectors={graph.connectors}
        strata={graph.strata}
        hiddenKinds={hiddenKinds}
        hiddenConnectors={hiddenConnectors}
        stratumFocus={stratumFocus}
        spotlightIds={spotlight}
        inferredEdges={inferredEdges}
        showInferred={showInferred}
        selectedId={selectedId}
        onSelect={onSelect}
      />
    );
  }
  return (
    <GraphCanvas
      nodes={graph.nodes}
      edges={graph.edges}
      kinds={graph.kinds}
      connectors={graph.connectors}
      hiddenKinds={hiddenKinds}
      hiddenConnectors={hiddenConnectors}
      stratumFocus={stratumFocus}
      spotlightIds={spotlight}
      inferredEdges={inferredEdges}
      showInferred={showInferred}
      showEdgeLabels={showEdgeLabels}
      selectedId={selectedId}
      onSelect={onSelect}
      termTips={termTips}
      onBadgeClick={onBadgeClick}
      zoom={zoom}
      onZoomChange={onZoomChange}
      ready={ready}
    />
  );
}

function SelectedInspector({
  graph,
  node,
  termTips,
  wikiPages,
  onClose,
  onSelect,
  onAddRelationship,
  onDraftTerm,
  onOpenWikiPage,
}: Readonly<{
  graph: ExploreGraphData;
  node: ExploreNode;
  termTips: Readonly<Record<string, string>>;
  wikiPages: Readonly<Record<string, WikiRef>>;
  onClose: () => void;
  onSelect: (id: string) => void;
  onAddRelationship: () => void;
  onDraftTerm: () => void;
  onOpenWikiPage?: (pageId: string) => void;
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
      { direction, connectorLabel, otherId, otherName: other.name, rationale: edge.rationale },
    ];
  });
  return (
    <InspectorPanel
      node={node}
      kind={kind}
      stratumLabel={strataMap.get(kind.stratum)?.label ?? ""}
      relations={relations}
      termTip={new Map(Object.entries(termTips)).get(node.id)}
      wikiPage={new Map(Object.entries(wikiPages)).get(node.id)}
      onClose={onClose}
      onSelectOther={onSelect}
      onAddRelationship={onAddRelationship}
      onDraftTerm={onDraftTerm}
      onOpenWikiPage={onOpenWikiPage}
    />
  );
}

export function ExploreTemplate(props: Readonly<ExploreTemplateProps>) {
  const { graph, askAnswer, stats, currentVersion } = props;
  const { toast } = useToast();
  const [selectedId, setSelectedId] = useState<string | null>(
    props.initialSelectedId ?? null,
  );
  const [hiddenKinds, setHiddenKinds] = useState<readonly string[]>([]);
  const [hiddenConnectors, setHiddenConnectors] = useState<readonly string[]>([]);
  const [stratumFocus, setStratumFocus] = useState("all");
  const [view, setView] = useState<"2d" | "3d">("2d");
  const [showEdgeLabels, setShowEdgeLabels] = useState(true);
  const [showInferred, setShowInferred] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [propertyFilters, setPropertyFilters] = useState<readonly PropertyFilter[]>([]);
  const [openPanel, setOpenPanel] = useState<DockPanelId | null>(null);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [entityDrawerOpen, setEntityDrawerOpen] = useState(false);
  const [relDrawer, setRelDrawer] = useState<{ open: boolean; source: string }>({
    open: false,
    source: "",
  });
  const [askActive, setAskActive] = useState(false);
  const [govOn, setGovOn] = useState(true);
  const [impactOn, setImpactOn] = useState(false);

  // Governance layer off = the Driver kind + Influences edges grey out (one mechanism).
  const effHiddenKinds = govOn ? hiddenKinds : [...new Set([...hiddenKinds, GOV_KIND])];
  const effHiddenConnectors = govOn
    ? hiddenConnectors
    : [...new Set([...hiddenConnectors, GOV_CONNECTOR])];
  const spotlight = spotlightFor({
    askActive,
    askAnswer,
    impactOn,
    selectedId,
    edges: graph.edges,
  });
  const selectedNode = graph.nodes.find((n) => n.id === selectedId);
  const domains = [...new Set(["Company-wide", ...graph.nodes.map((n) => n.domain)])];
  const govCount = graph.nodes.filter((n) => n.kind === GOV_KIND).length;
  const nodeName = (id: string): string =>
    graph.nodes.find((n) => n.id === id)?.name ?? id;
  const filtersActive =
    hiddenKinds.length > 0 ||
    hiddenConnectors.length > 0 ||
    stratumFocus !== "all" ||
    propertyFilters.length > 0;

  const handleBadgeClick = (nodeId: string, hasTerm: boolean) => {
    if (hasTerm) {
      setSelectedId(nodeId);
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
  const saveEntity = (input: NewEntityInput) => {
    props.onCreateEntity(input);
    setEntityDrawerOpen(false);
    toast("success", `“${input.name}” added to the draft — it's on the canvas now.`);
  };
  const saveRelationship = (input: NewRelationshipInput) => {
    props.onCreateRelationship(input);
    setRelDrawer({ open: false, source: "" });
    const label =
      new Map(Object.entries(graph.connectors)).get(input.connector)?.label ??
      input.connector;
    toast(
      "success",
      `${nodeName(input.source)} — ${label} → ${nodeName(input.target)} added to the draft.`,
    );
  };
  const openNewEntity = () => {
    setNewMenuOpen(false);
    setEntityDrawerOpen(true);
  };
  const openNewRelationship = (source: string) => {
    setNewMenuOpen(false);
    setRelDrawer({ open: true, source });
  };

  return (
    <main className="relative h-full min-h-0 overflow-hidden">
      <CanvasView
        view={view}
        graph={graph}
        hiddenKinds={effHiddenKinds}
        hiddenConnectors={effHiddenConnectors}
        stratumFocus={stratumFocus}
        spotlight={spotlight}
        inferredEdges={props.inferredEdges}
        showInferred={showInferred}
        showEdgeLabels={showEdgeLabels}
        selectedId={selectedId}
        onSelect={setSelectedId}
        termTips={props.termTips}
        onBadgeClick={handleBadgeClick}
        zoom={zoom}
        onZoomChange={setZoom}
        ready={props.ready}
      />
      <CanvasDock
        openPanel={openPanel}
        onTogglePanel={(panel) => {
          setOpenPanel((current) => (current === panel ? null : panel));
        }}
        newMenuOpen={newMenuOpen}
        onToggleNewMenu={() => {
          setNewMenuOpen((open) => !open);
        }}
        onNewEntity={openNewEntity}
        onNewRelationship={() => {
          openNewRelationship(selectedId ?? "");
        }}
        govOn={govOn}
        govCount={govCount}
        onToggleGov={setGovOn}
        onProvenanceInfo={() => {
          toast("info", "Provenance trails land with the Activity screen.");
        }}
        impactOn={impactOn}
        onToggleImpact={setImpactOn}
        onDiffInfo={() => {
          toast("info", "The version diff overlay lands with the Versions screen.");
        }}
        versions={props.versions}
        onOpenVersions={props.onOpenVersions}
      />
      <StrataSeg strata={graph.strata} value={stratumFocus} onChange={setStratumFocus} />
      <KpiStrip stats={stats} currentVersion={currentVersion} />
      <LegendPanel
        className="absolute bottom-4 left-4 z-20"
        strata={graph.strata}
        kinds={graph.kinds}
        connectors={graph.connectors}
        nodes={graph.nodes}
        edges={graph.edges}
        hiddenKinds={hiddenKinds}
        hiddenConnectors={hiddenConnectors}
        onToggleKind={(id) => {
          setHiddenKinds((list) => toggleIn(list, id));
        }}
        onToggleConnector={(id) => {
          setHiddenConnectors((list) => toggleIn(list, id));
        }}
        onIsolateKind={(id) => {
          setHiddenKinds(Object.keys(graph.kinds).filter((k) => k !== id));
        }}
        onIsolateConnector={(id) => {
          setHiddenConnectors(Object.keys(graph.connectors).filter((c) => c !== id));
        }}
        showEdgeLabels={showEdgeLabels}
        onToggleEdgeLabels={() => {
          setShowEdgeLabels((on) => !on);
        }}
        inferredCount={props.inferredEdges.length}
        showInferred={showInferred}
        onToggleInferred={() => {
          setShowInferred((on) => !on);
        }}
        propertyFilters={propertyFilters}
        onAddPropertyFilter={(filter) => {
          setPropertyFilters((list) => [...list, filter]);
        }}
        onRemovePropertyFilter={(index) => {
          setPropertyFilters((list) => list.filter((_, i) => i !== index));
        }}
        resetVisible={filtersActive}
        onReset={() => {
          setHiddenKinds([]);
          setHiddenConnectors([]);
          setStratumFocus("all");
          setPropertyFilters([]);
        }}
        meta={`${String(Object.keys(graph.kinds).length)} types · published ${currentVersion}`}
        onZoomIn={() => {
          setZoom((z) => clampZoom(z * 1.25));
        }}
        onZoomOut={() => {
          setZoom((z) => clampZoom(z / 1.25));
        }}
        onZoomFit={() => {
          setZoom(1);
        }}
      />
      <ViewSeg view={view} onChange={setView} />
      {selectedNode !== undefined && (
        <SelectedInspector
          graph={graph}
          node={selectedNode}
          termTips={props.termTips}
          wikiPages={props.wikiPages}
          onClose={() => {
            setSelectedId(null);
          }}
          onSelect={setSelectedId}
          onAddRelationship={() => {
            openNewRelationship(selectedNode.id);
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
        currentVersion={currentVersion}
        onAsk={() => {
          setAskActive(true);
        }}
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
