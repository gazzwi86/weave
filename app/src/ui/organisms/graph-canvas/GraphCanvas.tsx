"use client";

import {
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type PointerEvent,
  type WheelEvent,
} from "react";

import { cx } from "@ui/atoms/cx";
import { Spinner } from "@ui/atoms/Spinner";

import {
  clampZoom,
  edgePath,
  labelOffset,
  STRATUM_OFFSET,
  VIEW_H,
  VIEW_W,
  viewBoxFor,
  visibleLabelIndices,
  type CanvasEdge,
  type CanvasNode,
  type ConnectorMeta,
  type KindMeta,
  type LabelBox,
  type Point,
} from "./model";
import { BookGlyph, MarkerDefs, NodeGlyph } from "./shapes";
import "./graph-canvas.css";

/**
 * GraphCanvas — the Explore 2D whiteboard as a props-driven organism: SVG
 * viewBox rendering per-kind glyphs, typed edges (markers, dash styles,
 * toggleable mid-edge labels), grey-out filtering (Bloom pattern: dim, never
 * remove), stratum emphasis, draggable nodes (4px threshold preserves click),
 * wheel zoom, glossary term badges, a minimap, and a fade-in load state.
 * Visual truth: refit-mock.html's explore canvas.
 */
export interface GraphCanvasProps {
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
  kinds: Readonly<Record<string, KindMeta>>;
  connectors: Readonly<Record<string, ConnectorMeta>>;
  /** Kind ids toggled OFF — matching nodes (and their edges) grey out. */
  hiddenKinds?: readonly string[];
  /** Connector ids toggled OFF — matching edges grey out. */
  hiddenConnectors?: readonly string[];
  /** "all" or a stratum id — other strata fade and layers shift apart. */
  stratumFocus?: string;
  /** When set, ONLY these node ids stay lit (ask answers, impact overlay). */
  spotlightIds?: readonly string[] | null;
  /** Reasoner x-ray: dashed accent edges, drawn when `showInferred`. */
  inferredEdges?: readonly CanvasEdge[];
  showInferred?: boolean;
  /** Connector-type text on every edge (hover always reveals). */
  showEdgeLabels?: boolean;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** nodeId → glossary tip. Present = book badge; absent = dashed "no term". */
  termTips?: Readonly<Record<string, string>>;
  onBadgeClick?: (nodeId: string, hasTerm: boolean) => void;
  /** 1 = fit; clamped to the mock's 0.4–3.1 range. */
  zoom?: number;
  /** Wheel zoom lands here — omit to disable wheel zooming. */
  onZoomChange?: (zoom: number) => void;
  /** False = hidden behind the load overlay; flips true → graph fades in. */
  ready?: boolean;
  loadingLabel?: string;
  /** Fires after a drag completes, with the node's new layout position. */
  onNodeMove?: (id: string, x: number, y: number) => void;
  showMinimap?: boolean;
  className?: string;
}

const DRAG_THRESHOLD_PX = 4;
const FALLBACK_KIND: KindMeta = {
  label: "Entity",
  stratum: "",
  color: "#8a95a8",
  shape: "circle",
};

interface DragState {
  id: string;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
  moved: boolean;
}

interface NodeFlags {
  dim: boolean;
  strDim: boolean;
  spot: boolean;
}

interface NodeHandlers {
  down: (event: PointerEvent<SVGGElement>) => void;
  move: (event: PointerEvent<SVGGElement>) => void;
  up: (event: PointerEvent<SVGGElement>) => void;
  key: (event: KeyboardEvent<SVGGElement>) => void;
}

/** Grey-out state resolver — one place derives every dim/spot decision. */
interface FilterCtx {
  nodeById: ReadonlyMap<string, CanvasNode>;
  kindOf: (id: string) => KindMeta;
  flagsOf: (node: CanvasNode) => NodeFlags;
  edgeDim: (edge: CanvasEdge) => boolean;
}

function buildFilterCtx(args: {
  nodes: readonly CanvasNode[];
  kinds: Readonly<Record<string, KindMeta>>;
  hiddenKinds: readonly string[];
  hiddenConnectors: readonly string[];
  stratumFocus: string;
  spotlightIds: readonly string[] | null;
}): FilterCtx {
  const nodeById = new Map(args.nodes.map((n) => [n.id, n]));
  const kindMap = new Map(Object.entries(args.kinds));
  const hiddenKindSet = new Set(args.hiddenKinds);
  const hiddenConnSet = new Set(args.hiddenConnectors);
  const spotSet = args.spotlightIds === null ? null : new Set(args.spotlightIds);
  const kindOf = (id: string): KindMeta => kindMap.get(id) ?? FALLBACK_KIND;
  const flagsOf = (node: CanvasNode): NodeFlags => {
    if (spotSet !== null) {
      const spot = spotSet.has(node.id);
      return { dim: !spot, strDim: false, spot };
    }
    const dim = hiddenKindSet.has(node.kind);
    const strDim =
      !dim &&
      args.stratumFocus !== "all" &&
      kindOf(node.kind).stratum !== args.stratumFocus;
    return { dim, strDim, spot: false };
  };
  const endpointDimmed = (id: string): boolean => {
    const node = nodeById.get(id);
    if (node === undefined) return true;
    const flags = flagsOf(node);
    return flags.dim || flags.strDim;
  };
  const edgeDim = (edge: CanvasEdge): boolean => {
    if (spotSet !== null) return !(spotSet.has(edge.source) && spotSet.has(edge.target));
    return (
      hiddenConnSet.has(edge.connector) ||
      endpointDimmed(edge.source) ||
      endpointDimmed(edge.target)
    );
  };
  return { nodeById, kindOf, flagsOf, edgeDim };
}

const INFERRED_META: ConnectorMeta = {
  label: "inferred",
  dash: "3 4",
  markerStart: "",
  markerEnd: "",
  weight: "",
};

/** One resolved edge ready to draw — geometry computed once, reused for culling. */
interface EdgeDraw {
  key: string;
  edge: CanvasEdge;
  meta: ConnectorMeta;
  geom: ReturnType<typeof edgePath>;
  dim: boolean;
  curve?: number;
  inferred?: boolean;
}

function EdgeLayer({
  edges,
  inferredEdges,
  showInferred,
  showEdgeLabels,
  connectors,
  ctx,
  posOf,
  selectedId,
  zoom,
}: Readonly<{
  edges: readonly CanvasEdge[];
  inferredEdges: readonly CanvasEdge[];
  showInferred: boolean;
  showEdgeLabels: boolean;
  connectors: Readonly<Record<string, ConnectorMeta>>;
  ctx: FilterCtx;
  posOf: (node: CanvasNode) => Point;
  selectedId: string | null;
  zoom: number;
}>): JSX.Element {
  const connMap = new Map(Object.entries(connectors));
  const endpoints = (edge: CanvasEdge) => {
    const from = ctx.nodeById.get(edge.source);
    const to = ctx.nodeById.get(edge.target);
    return from !== undefined && to !== undefined ? { from, to } : null;
  };

  // Resolve primary edges once (geometry + meta), then declutter their labels:
  // labels that would collide fall back to hover-reveal instead of stacking.
  const draws: EdgeDraw[] = [];
  edges.forEach((edge, index) => {
    const ends = endpoints(edge);
    const meta = connMap.get(edge.connector);
    if (ends === null || meta === undefined) return;
    draws.push({
      key: `${edge.source}-${edge.target}-${edge.connector}-${String(index)}`,
      edge,
      meta,
      geom: edgePath(posOf(ends.from), posOf(ends.to)),
      dim: ctx.edgeDim(edge),
    });
  });
  const boxes: LabelBox[] = draws.map((d) => ({
    x: d.geom.labelX,
    y: d.geom.labelY,
    text: d.meta.label,
  }));
  const priority = new Set(
    draws.flatMap((d, i) =>
      selectedId !== null &&
      (d.edge.source === selectedId || d.edge.target === selectedId)
        ? [i]
        : [],
    ),
  );
  const shown = visibleLabelIndices({ boxes, priority, zoom });

  return (
    <>
      {draws.map((d, index) => (
        <EdgeView
          key={d.key}
          meta={d.meta}
          geom={d.geom}
          dim={d.dim}
          labelHidden={!showEdgeLabels || !shown.has(index)}
        />
      ))}
      {showInferred &&
        inferredEdges.map((edge, index) => {
          const ends = endpoints(edge);
          if (ends === null) return null;
          return (
            <EdgeView
              key={`inf-${edge.source}-${edge.target}-${String(index)}`}
              meta={INFERRED_META}
              geom={edgePath(posOf(ends.from), posOf(ends.to), 30)}
              dim={ctx.edgeDim(edge)}
              labelHidden={!showEdgeLabels}
              inferred
            />
          );
        })}
    </>
  );
}

function NodeLayer({
  nodes,
  ctx,
  stratumFocus,
  selectedId,
  termTips,
  handlersFor,
  onBadgeClick,
  posOf,
}: Readonly<{
  nodes: readonly CanvasNode[];
  ctx: FilterCtx;
  stratumFocus: string;
  selectedId: string | null;
  termTips: Readonly<Record<string, string>>;
  handlersFor: (node: CanvasNode) => NodeHandlers;
  onBadgeClick: ((nodeId: string, hasTerm: boolean) => void) | undefined;
  posOf: (node: CanvasNode) => Point;
}>): JSX.Element {
  const tipMap = new Map(Object.entries(termTips));
  return (
    <>
      {nodes.map((node) => {
        const meta = ctx.kindOf(node.kind);
        const shift =
          stratumFocus === "all" ? 0 : (STRATUM_OFFSET.get(meta.stratum) ?? 0);
        return (
          <NodeView
            key={node.id}
            node={node}
            meta={meta}
            pos={posOf(node)}
            flags={ctx.flagsOf(node)}
            selected={node.id === selectedId}
            stratumShift={shift}
            termTip={tipMap.get(node.id)}
            handlers={handlersFor(node)}
            onBadgeClick={onBadgeClick}
          />
        );
      })}
    </>
  );
}

function EdgeView({
  meta,
  geom,
  dim,
  labelHidden,
  inferred,
}: Readonly<{
  meta: ConnectorMeta;
  geom: ReturnType<typeof edgePath>;
  dim: boolean;
  labelHidden: boolean;
  inferred?: boolean;
}>): JSX.Element {
  const marker = (id: string): string | undefined =>
    id === "" ? undefined : `url(#gc-mk-${id})`;
  return (
    <g className={cx("gc-edgeg", dim && "gc-dim")}>
      <path className="gc-hit" d={geom.d} />
      <path
        className={cx(
          "gc-edge",
          meta.weight === "w1" && "gc-w1",
          meta.weight === "w2" && "gc-w2",
          inferred === true && "gc-inferred",
        )}
        d={geom.d}
        strokeDasharray={meta.dash === "" ? undefined : meta.dash}
        markerStart={marker(meta.markerStart)}
        markerEnd={marker(meta.markerEnd)}
      />
      <text
        className={cx("gc-edge-label", labelHidden && "gc-label-off")}
        x={geom.labelX}
        y={geom.labelY}
        textAnchor="middle"
      >
        {meta.label}
      </text>
    </g>
  );
}

function TermBadge({
  node,
  offset,
  tip,
  onBadgeClick,
}: Readonly<{
  node: CanvasNode;
  offset: number;
  tip: string | undefined;
  onBadgeClick: ((nodeId: string, hasTerm: boolean) => void) | undefined;
}>): JSX.Element {
  const hasTerm = tip !== undefined;
  return (
    <g
      role="button"
      aria-label={
        hasTerm
          ? `Glossary term for ${node.name}`
          : `No glossary term for ${node.name} — draft one`
      }
      className={cx("gc-tbadge", hasTerm ? "gc-has" : "gc-none")}
      transform={`translate(26,${String(2 - offset)})`}
      onPointerDown={(event) => {
        event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();
        onBadgeClick?.(node.id, hasTerm);
      }}
    >
      <title>
        {tip ?? `No glossary term describes ${node.name} yet — click to draft one.`}
      </title>
      <circle r={hasTerm ? 8 : 7} />
      <BookGlyph />
    </g>
  );
}

function NodeView({
  node,
  meta,
  pos,
  flags,
  selected,
  stratumShift,
  termTip,
  handlers,
  onBadgeClick,
}: Readonly<{
  node: CanvasNode;
  meta: KindMeta;
  pos: Point;
  flags: NodeFlags;
  selected: boolean;
  stratumShift: number;
  termTip: string | undefined;
  handlers: NodeHandlers;
  onBadgeClick: ((nodeId: string, hasTerm: boolean) => void) | undefined;
}>): JSX.Element {
  const off = labelOffset(meta.shape);
  return (
    <g
      className={cx(
        "gc-node",
        flags.dim && "gc-dim",
        flags.strDim && "gc-strdim",
        flags.spot && "gc-spot",
        selected && "gc-selected",
      )}
      transform={`translate(${String(pos.x)},${String(pos.y)})`}
      data-node-id={node.id}
    >
      <g
        className="gc-ninner"
        style={
          stratumShift === 0
            ? undefined
            : { transform: `translateY(${String(stratumShift)}px)` }
        }
      >
        <g
          role="button"
          tabIndex={0}
          aria-label={node.name}
          onPointerDown={handlers.down}
          onPointerMove={handlers.move}
          onPointerUp={handlers.up}
          onPointerCancel={handlers.up}
          onKeyDown={handlers.key}
        >
          <NodeGlyph shape={meta.shape} color={meta.color} />
          <text className="gc-node-kind" y={-off - 12}>
            {meta.label}
          </text>
          <text className="gc-node-label" y={off + 16}>
            {node.name}
          </text>
        </g>
        <TermBadge node={node} offset={off} tip={termTip} onBadgeClick={onBadgeClick} />
      </g>
    </g>
  );
}

/** Graph svg classes — extracted so the main component stays under budget. */
function graphClass(ready: boolean, dragging: boolean): string {
  return cx(
    "gc-graph absolute inset-0 h-full w-full",
    !ready && "gc-loading",
    dragging && "gc-dragging",
  );
}

function CanvasOverlays({
  ready,
  loadingLabel,
  showMinimap,
  dots,
  zoom,
}: Readonly<{
  ready: boolean;
  loadingLabel: string;
  showMinimap: boolean;
  dots: readonly (Point & { color: string })[];
  zoom: number;
}>): JSX.Element {
  return (
    <>
      {showMinimap && <Minimap dots={dots} zoom={zoom} />}
      {!ready && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3.5 bg-bg text-md text-text-subtle">
          <Spinner size={32} label="Loading the canvas" />
          <span>{loadingLabel}</span>
        </div>
      )}
    </>
  );
}

function Minimap({
  dots,
  zoom,
}: Readonly<{
  dots: readonly (Point & { color: string })[];
  zoom: number;
}>): JSX.Element {
  const vb = viewBoxFor(zoom);
  const x = Math.max(0, Math.min(148, (vb.x * 148) / VIEW_W));
  const y = Math.max(0, Math.min(88, (vb.y * 88) / VIEW_H));
  const w = Math.min(148 - x, (vb.w * 148) / VIEW_W);
  const h = Math.min(88 - y, (vb.h * 88) / VIEW_H);
  return (
    <div className="glass absolute right-4 bottom-4 z-20 h-[100px] w-[160px] p-1.5">
      <svg viewBox="0 0 148 88" className="block h-full w-full" aria-hidden>
        {dots.map((dot, index) => (
          <circle
            key={index}
            cx={(dot.x * 148) / VIEW_W}
            cy={(dot.y * 88) / VIEW_H}
            r="2.4"
            fill={dot.color}
          />
        ))}
        <rect className="gc-mm-view" rx="2" x={x} y={y} width={w} height={h} />
      </svg>
    </div>
  );
}

export function GraphCanvas({
  nodes,
  edges,
  kinds,
  connectors,
  hiddenKinds = [],
  hiddenConnectors = [],
  stratumFocus = "all",
  spotlightIds = null,
  inferredEdges = [],
  showInferred = false,
  showEdgeLabels = true,
  selectedId = null,
  onSelect,
  termTips = {},
  onBadgeClick,
  zoom = 1,
  onZoomChange,
  ready = true,
  loadingLabel = "Laying out the graph…",
  onNodeMove,
  showMinimap = true,
  className,
}: Readonly<GraphCanvasProps>) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [positions, setPositions] = useState<ReadonlyMap<string, Point>>(new Map());
  const [dragging, setDragging] = useState(false);

  const posOf = (node: CanvasNode): Point =>
    positions.get(node.id) ?? { x: node.x, y: node.y };
  const ctx = buildFilterCtx({
    nodes,
    kinds,
    hiddenKinds,
    hiddenConnectors,
    stratumFocus,
    spotlightIds,
  });

  const svgPointOf = (clientX: number, clientY: number): Point | null => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (ctm === null || ctm === undefined) return null;
    const point = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: point.x, y: point.y };
  };

  const handlersFor = (node: CanvasNode): NodeHandlers => ({
    down: (event) => {
      const pos = posOf(node);
      dragRef.current = {
        id: node.id,
        startClientX: event.clientX,
        startClientY: event.clientY,
        originX: pos.x,
        originY: pos.y,
        moved: false,
      };
    },
    move: (event) => {
      const drag = dragRef.current;
      if (drag === null) return;
      const dist = Math.hypot(
        event.clientX - drag.startClientX,
        event.clientY - drag.startClientY,
      );
      if (!drag.moved && dist < DRAG_THRESHOLD_PX) return; // click-to-select survives
      if (!drag.moved) {
        drag.moved = true;
        setDragging(true);
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Synthetic test events carry no live pointer — capture is best-effort.
        }
      }
      const from = svgPointOf(drag.startClientX, drag.startClientY);
      const to = svgPointOf(event.clientX, event.clientY);
      if (from === null || to === null) return;
      const next: Point = {
        x: Math.round(drag.originX + to.x - from.x),
        y: Math.round(drag.originY + to.y - from.y),
      };
      setPositions((prev) => new Map(prev).set(drag.id, next));
    },
    up: () => {
      const drag = dragRef.current;
      if (drag === null) return;
      dragRef.current = null;
      setDragging(false);
      if (drag.moved) {
        const pos = posOf(node);
        onNodeMove?.(node.id, pos.x, pos.y);
      } else {
        onSelect?.(node.id);
      }
    },
    key: (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onSelect?.(node.id);
      }
    },
  });

  const handleWheel = (event: WheelEvent<SVGSVGElement>) => {
    if (onZoomChange === undefined) return;
    onZoomChange(clampZoom(zoom * (event.deltaY < 0 ? 1.15 : 0.87)));
  };

  const vb = viewBoxFor(zoom);

  return (
    <div className={cx("gc-canvas relative h-full w-full overflow-hidden", className)}>
      <svg
        ref={svgRef}
        aria-label="Model graph"
        className={graphClass(ready, dragging)}
        viewBox={`${String(vb.x)} ${String(vb.y)} ${String(vb.w)} ${String(vb.h)}`}
        preserveAspectRatio="xMidYMid meet"
        onWheel={handleWheel}
      >
        <MarkerDefs />
        <EdgeLayer
          edges={edges}
          inferredEdges={inferredEdges}
          showInferred={showInferred}
          showEdgeLabels={showEdgeLabels}
          connectors={connectors}
          ctx={ctx}
          posOf={posOf}
          selectedId={selectedId}
          zoom={zoom}
        />
        <NodeLayer
          nodes={nodes}
          ctx={ctx}
          stratumFocus={stratumFocus}
          selectedId={selectedId}
          termTips={termTips}
          handlersFor={handlersFor}
          onBadgeClick={onBadgeClick}
          posOf={posOf}
        />
      </svg>
      <CanvasOverlays
        ready={ready}
        loadingLabel={loadingLabel}
        showMinimap={showMinimap}
        dots={nodes.map((n) => ({ ...posOf(n), color: ctx.kindOf(n.kind).color }))}
        zoom={zoom}
      />
    </div>
  );
}
