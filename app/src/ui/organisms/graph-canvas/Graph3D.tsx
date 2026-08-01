"use client";

import { useCallback, useEffect, useRef, useState, type JSX } from "react";
// Type-only import — the actual module is loaded at runtime via `void import(...)`
// below, inside a useEffect, so 3d-force-graph never touches the server bundle
// (it needs `document`/WebGL at import time). `three` itself is a declared
// dependency and is import-safe everywhere — solids3d.ts imports it statically.
import type { ForceGraph3DInstance } from "3d-force-graph";
import type { Group } from "three";

import { cx } from "@ui/atoms/cx";
import { Spinner } from "@ui/atoms/Spinner";

import { graph3DAccessors } from "./graph3DStyles";
import { buildShelfOverlay, disposeShelfOverlay, disposeSolidCaches } from "./solids3d";
import "./graph-canvas.css";
import {
  strata3DLayout,
  type CanvasEdge,
  type CanvasNode,
  type ConnectorMeta,
  type KindMeta,
  type Link3D,
  type Node3D,
  type StratumMeta,
} from "./model";

/**
 * Graph3D — the Explore canvas: the four strata flown as bands of per-kind
 * shelves (3d-force-graph, orbit controls), nodes drawn as the six-solid
 * semiotic vocabulary (solids3d.ts). Selection stays in 3D — clicking a node
 * calls back to open the shared inspector; the parent holds `selectedId`.
 * First entry runs a ~500ms spinner dwell then fades the scene in.
 * WebGL/canvas absent (jsdom, no-GL) → a testable flat-strata fallback, never
 * a crash. Visual truth: prototype.html (rails, solids).
 */
export interface Graph3DProps {
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
  kinds: Readonly<Record<string, KindMeta>>;
  connectors: Readonly<Record<string, ConnectorMeta>>;
  strata: Readonly<Record<string, StratumMeta>>;
  hiddenKinds?: readonly string[];
  hiddenConnectors?: readonly string[];
  /** Toggled legend tags — nodes carrying none of them grey out (match ANY). */
  activeTags?: readonly string[];
  stratumFocus?: string;
  spotlightIds?: readonly string[] | null;
  inferredEdges?: readonly CanvasEdge[];
  showInferred?: boolean;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  loadingLabel?: string;
  className?: string;
}

const MIN_DWELL_MS = 500;

type Status = "loading" | "ready" | "fallback";
type Graph3DApi = ForceGraph3DInstance<Node3D, Link3D>;
/** v1.80 constructs with `new ForceGraph3D(el, opts)`; re-typed to our node/link. */
type Graph3DCtor = new (el: HTMLElement, opts?: { controlType?: string }) => Graph3DApi;

/** Stratum hues arrive as CSS `var(...)` tokens — three.js needs real colours. */
function cssColorResolver(el: HTMLElement): (color: string) => string {
  return (color) => {
    if (!color.startsWith("var(")) return color;
    const value = getComputedStyle(el).getPropertyValue(color.slice(4, -1)).trim();
    return value === "" ? "#8a95a8" : value;
  };
}

function hasWebGL(): boolean {
  try {
    // Automated browsers (story tests, e2e) take the deterministic fallback:
    // a WebGL scene is a per-instance requestAnimationFrame loop, and a dozen
    // of them across parallel test iframes starve unrelated tests into flaky
    // timeouts. Humans (incl. `pnpm storybook`) still get the real scene.
    if (navigator.webdriver) return false;
    const probe = document.createElement("canvas");
    return Boolean(probe.getContext("webgl2") ?? probe.getContext("webgl"));
  } catch {
    return false;
  }
}

function Hint3D(): JSX.Element {
  return (
    <div className="glass pointer-events-none absolute bottom-[86px] left-1/2 z-[22] flex -translate-x-1/2 items-center gap-2 px-3.5 py-[7px] text-sm text-text-muted">
      Click a node to inspect · drag to orbit
    </div>
  );
}

/** Nodes grouped by stratum as selectable chips — shared by the no-WebGL
 *  fallback and the keyboard-accessible list that shadows the WebGL scene. */
function StrataNodeList({
  nodes,
  kinds,
  strata,
  selectedId,
  onSelect,
}: Readonly<{
  nodes: readonly CanvasNode[];
  kinds: Readonly<Record<string, KindMeta>>;
  strata: Readonly<Record<string, StratumMeta>>;
  selectedId: string | null;
  onSelect: ((id: string) => void) | undefined;
}>): JSX.Element {
  const kindMap = new Map(Object.entries(kinds));
  return (
    <>
      {Object.entries(strata).map(([sid, stratum]) => {
        const layer = nodes.filter((n) => kindMap.get(n.kind)?.stratum === sid);
        return (
          <div key={sid} className="glass flex flex-col gap-2 p-3">
            <div
              className="text-2xs font-semibold tracking-[.07em] uppercase"
              style={{ color: stratum.color }}
            >
              {stratum.label}
              <span className="ml-2 text-text-subtle">{layer.length} entities</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {layer.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  data-node-id={n.id}
                  aria-label={`${n.name} — ${kindMap.get(n.kind)?.label ?? n.kind}`}
                  aria-current={n.id === selectedId}
                  onClick={() => {
                    onSelect?.(n.id);
                  }}
                  className={cx(
                    "rounded-full border px-2.5 py-1 text-2xs",
                    n.id === selectedId
                      ? "border-accent text-accent"
                      : "border-border-soft text-text-muted hover:text-text",
                  )}
                >
                  {n.name}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** No-WebGL / SSR path: the strata still read as ordered layers, nodes selectable. */
function StrataFallback(
  props: Readonly<{
    nodes: readonly CanvasNode[];
    kinds: Readonly<Record<string, KindMeta>>;
    strata: Readonly<Record<string, StratumMeta>>;
    selectedId: string | null;
    onSelect: ((id: string) => void) | undefined;
  }>,
): JSX.Element {
  return (
    <div
      className="absolute inset-0 z-10 flex flex-col gap-3 overflow-auto bg-bg p-6"
      role="group"
      aria-label="Strata layers"
    >
      <p className="text-sm text-text-subtle">
        3D preview unavailable here — the four strata as stacked layers.
      </p>
      <StrataNodeList {...props} />
    </div>
  );
}

/**
 * Keyboard/screen-reader access to the WebGL scene: 3d-force-graph is
 * mouse-only, so this parallel list makes every node focusable and Enter-
 * selectable. Visually hidden until focused (`focus-within`), so keyboard-only
 * sighted users see where they are without cluttering the pointer experience.
 */
function KeyboardNodeList(
  props: Readonly<{
    nodes: readonly CanvasNode[];
    kinds: Readonly<Record<string, KindMeta>>;
    strata: Readonly<Record<string, StratumMeta>>;
    selectedId: string | null;
    onSelect: ((id: string) => void) | undefined;
  }>,
): JSX.Element {
  return (
    <div
      role="group"
      aria-label="Nodes — keyboard-accessible list"
      className="sr-only z-30 flex-col gap-3 overflow-auto bg-bg/95 p-6 focus-within:not-sr-only focus-within:absolute focus-within:inset-0 focus-within:flex"
    >
      <p className="text-sm text-text-subtle">
        Keyboard view of the 3D strata — Tab through nodes, Enter to inspect.
      </p>
      <StrataNodeList {...props} />
    </div>
  );
}

/** Names the focused (hovered, else selected) node in-DOM — the 3D scene's label. */
function FocusChip({
  focusId,
  nodes,
  kinds,
}: Readonly<{
  focusId: string | null;
  nodes: readonly CanvasNode[];
  kinds: Readonly<Record<string, KindMeta>>;
}>): JSX.Element | null {
  const node = nodes.find((n) => n.id === focusId);
  if (node === undefined) return null;
  const meta = new Map(Object.entries(kinds)).get(node.kind);
  return (
    <div className="glass pointer-events-none absolute top-4 left-1/2 z-[22] flex -translate-x-1/2 items-center gap-2 px-3.5 py-[7px] text-sm text-text">
      <span
        aria-hidden
        className="h-2.5 w-2.5 flex-none rounded-full"
        style={{ background: meta?.color ?? "#8a95a8" }}
      />
      <span className="font-semibold">{node.name}</span>
      {meta !== undefined && <span className="text-text-subtle">· {meta.label}</span>}
    </div>
  );
}

export function Graph3D({
  nodes,
  edges,
  kinds,
  connectors,
  strata,
  hiddenKinds = [],
  hiddenConnectors = [],
  activeTags = [],
  stratumFocus = "all",
  spotlightIds = null,
  inferredEdges = [],
  showInferred = false,
  selectedId = null,
  onSelect,
  loadingLabel = "Preparing the 3D strata…",
  className,
}: Readonly<Graph3DProps>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const graphRef = useRef<Graph3DApi | null>(null);
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);
  const [status, setStatus] = useState<Status>("loading");
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  // The shelf overlay follows kinds/strata: `kindShelves()` moves node Y when
  // kinds change, so the rails must be rebuilt to match — disposing the old
  // overlay's GPU resources first. Runs via the effect below once the scene
  // exists; the async build effect calls the ref for the initial overlay.
  const overlayRef = useRef<Group | null>(null);
  const rebuildOverlay = useCallback(() => {
    const graph = graphRef.current;
    const el = containerRef.current;
    if (graph === null || el === null) return;
    if (overlayRef.current !== null) disposeShelfOverlay(overlayRef.current);
    const overlay = buildShelfOverlay({
      kinds,
      strata,
      resolveColor: cssColorResolver(el),
    });
    overlayRef.current = overlay;
    graph.scene().add(overlay);
  }, [kinds, strata]);
  const rebuildOverlayRef = useRef(rebuildOverlay);
  useEffect(() => {
    rebuildOverlayRef.current = rebuildOverlay;
    rebuildOverlay();
  }, [rebuildOverlay]);

  // Re-push data + restyle whenever a filter/selection prop changes — the
  // instance is built once, so this never rebuilds the scene, only re-styles it.
  const apply = useCallback(() => {
    const graph = graphRef.current;
    if (graph === null) return;
    const el = containerRef.current;
    if (el !== null) graph.width(el.clientWidth).height(el.clientHeight);
    const { nodes: n3d, links } = strata3DLayout({
      nodes,
      edges,
      kinds,
      inferredEdges,
      showInferred,
    });
    const style = graph3DAccessors({
      n3d,
      kinds,
      connectors,
      strata,
      hiddenKinds,
      hiddenConnectors,
      activeTags,
      stratumFocus,
      spotlightIds,
      selectedId,
    });
    // ponytail: graphData re-pushed on every restyle (incl. selection change) —
    // a full rebuild, but fine at 43 fixed-position nodes with no simulation
    // (warmup/cooldownTicks 0). Split restyle vs rebuild if the scene grows.
    graph
      .graphData({ nodes: n3d, links })
      .nodeThreeObject(style.nodeObject)
      .nodeLabel(style.nodeLabel)
      .linkColor(style.linkColor)
      .linkLabel(style.linkLabel)
      .linkWidth(style.linkWidth)
      .linkDirectionalParticles(style.linkParticles);
  }, [
    nodes,
    edges,
    kinds,
    connectors,
    strata,
    inferredEdges,
    showInferred,
    hiddenKinds,
    hiddenConnectors,
    activeTags,
    stratumFocus,
    spotlightIds,
    selectedId,
  ]);
  const applyRef = useRef(apply);
  // Keep the ref fresh AND restyle the live scene on every prop change (no-op
  // until the graph exists) — assigned in an effect, never during render.
  useEffect(() => {
    applyRef.current = apply;
    apply();
  }, [apply]);

  // Build once. Own spinner dwell here — the parent's `ready` is already true
  // by the time the user switches to 3D, so the entry flash is ours to cover.
  useEffect(() => {
    const el = containerRef.current;
    if (el === null || !hasWebGL()) {
      setStatus("fallback");
      return;
    }
    let cancelled = false;
    let dwell: ReturnType<typeof setTimeout> | undefined;
    const t0 = Date.now();
    // SSR-safety mechanism: dynamic import inside this client-only effect keeps
    // 3d-force-graph out of the server bundle. Do not convert this to a static
    // top-level import — that reintroduces SSR crashes (no `document`/WebGL server-side).
    void import("3d-force-graph")
      .then(({ default: ForceGraph3D }) => {
        if (cancelled || containerRef.current === null) return;
        const Ctor = ForceGraph3D as unknown as Graph3DCtor;
        const graph = new Ctor(containerRef.current, { controlType: "orbit" })
          .backgroundColor("rgba(0,0,0,0)")
          .showNavInfo(false)
          .warmupTicks(0)
          .cooldownTicks(0)
          .enableNodeDrag(false)
          .linkOpacity(0.6)
          .linkDirectionalArrowLength(2.5)
          .linkDirectionalArrowRelPos(1)
          .linkDirectionalParticleWidth(2.2)
          .linkDirectionalParticleSpeed(0.006)
          .linkDirectionalParticleColor(() => "rgba(34,211,238,0.9)") // accent flow glow
          .onNodeClick((n) => {
            onSelectRef.current?.(n.id);
          })
          .onNodeHover((n) => {
            setHoveredId(n?.id ?? null);
          });
        graph.cameraPosition({ x: 140, y: 360, z: 640 });
        graphRef.current = graph;
        rebuildOverlayRef.current();
        applyRef.current();
        dwell = setTimeout(
          () => {
            if (!cancelled) setStatus("ready");
          },
          Math.max(0, MIN_DWELL_MS - (Date.now() - t0)),
        );
      })
      .catch(() => {
        if (!cancelled) setStatus("fallback");
      });
    return () => {
      cancelled = true;
      clearTimeout(dwell);
      if (overlayRef.current !== null) {
        disposeShelfOverlay(overlayRef.current);
        overlayRef.current = null;
      }
      disposeSolidCaches();
      graphRef.current?._destructor();
      graphRef.current = null;
    };
  }, []);

  return (
    <div
      className={cx("gc-canvas relative h-full w-full overflow-hidden", className)}
      role="group"
      aria-label="3D strata view"
    >
      {status !== "fallback" && (
        <div
          ref={containerRef}
          className="absolute inset-0 transition-opacity duration-200 ease-out"
          style={{ opacity: status === "ready" ? 1 : 0 }}
        />
      )}
      <Graph3DChrome
        status={status}
        focusId={hoveredId ?? selectedId}
        loadingLabel={loadingLabel}
        nodes={nodes}
        kinds={kinds}
        strata={strata}
        selectedId={selectedId}
        onSelect={onSelect}
      />
    </div>
  );
}

/** All the status-dependent overlays — pulled out so Graph3D stays under budget. */
function Graph3DChrome({
  status,
  focusId,
  loadingLabel,
  nodes,
  kinds,
  strata,
  selectedId,
  onSelect,
}: Readonly<{
  status: Status;
  focusId: string | null;
  loadingLabel: string;
  nodes: readonly CanvasNode[];
  kinds: Readonly<Record<string, KindMeta>>;
  strata: Readonly<Record<string, StratumMeta>>;
  selectedId: string | null;
  onSelect: ((id: string) => void) | undefined;
}>): JSX.Element {
  const list = { nodes, kinds, strata, selectedId, onSelect };
  return (
    <>
      {status === "ready" && <Hint3D />}
      {status === "ready" && <FocusChip focusId={focusId} nodes={nodes} kinds={kinds} />}
      {status !== "fallback" && <KeyboardNodeList {...list} />}
      {status === "loading" && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3.5 bg-bg text-md text-text-subtle">
          <Spinner size={32} label="Loading the 3D strata" />
          <span>{loadingLabel}</span>
        </div>
      )}
      {status === "fallback" && <StrataFallback {...list} />}
    </>
  );
}
