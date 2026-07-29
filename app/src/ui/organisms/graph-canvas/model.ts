/**
 * Graph-canvas model — shared types + pure geometry for the Explore canvas.
 * Ported 1:1 from refit-mock.html (`edgeGeom`, `zoomGraph`, `STRATUM_OFFSET`);
 * the UI layer declares its own structural types so organisms stay decoupled
 * from the zod schemas (containers pass the BFF slices straight in).
 */

/** One node as the canvas needs it — the BFF `GraphNode` is a superset. */
export interface CanvasNode {
  id: string;
  kind: string;
  name: string;
  /** Layout position in the 1240×800 viewBox. */
  x: number;
  y: number;
}

/** One typed edge — `connector` keys into the connectors record. */
export interface CanvasEdge {
  source: string;
  target: string;
  connector: string;
  /** Optional "why this relationship holds" — surfaced in the inspector. */
  rationale?: string;
}

export interface KindMeta {
  label: string;
  stratum: string;
  /** Hex hue used on canvas glyphs and legend swatches. */
  color: string;
  /** Glyph id (BPMN / ArchiMate flavoured) — see shapes.tsx. */
  shape: string;
  /** 3D solid id ('sphere'|'cube'|'cylinder'|'octa'|'icosa'|'tetra') — see solids3d.ts. */
  solid?: string;
  description?: string;
}

export interface ConnectorMeta {
  label: string;
  description?: string;
  /** SVG stroke-dasharray, empty for solid. */
  dash: string;
  markerStart: string;
  markerEnd: string;
  /** "w1" (hairline) | "w2" (heavy) | "" (default). */
  weight: string;
}

export interface StratumMeta {
  label: string;
  /** Stratum hue (token var) — assigned by the caller, the BFF has no colors. */
  color: string;
  description?: string;
}

export interface Point {
  x: number;
  y: number;
}

/* ---- canvas geometry (mock viewBox 0 0 1240 800) ---- */
export const VIEW_W = 1240;
export const VIEW_H = 800;
/** Mock zoom bounds: viewBox width 400–3100 → zoom 0.4–3.1 (min ~0.4). */
export const MIN_ZOOM = VIEW_W / 3100;
export const MAX_ZOOM = VIEW_W / 400;

export const clampZoom = (zoom: number): number =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

/** ViewBox for a zoom level, centred on the canvas (the mock zooms about centre). */
export function viewBoxFor(zoom: number): { x: number; y: number; w: number; h: number } {
  const w = VIEW_W / clampZoom(zoom);
  const h = (w * VIEW_H) / VIEW_W;
  return { x: (VIEW_W - w) / 2, y: (VIEW_H - h) / 2, w, h };
}

const EDGE_TRIM = 33;

/**
 * Quadratic edge path between two node centres, trimmed clear of the glyphs,
 * with the label anchor riding the curve (mock `edgeGeom`, k = curve offset).
 */
export function edgePath(
  a: Point,
  b: Point,
  k = 14,
): { d: string; labelX: number; labelY: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const ax = a.x + ux * EDGE_TRIM;
  const ay = a.y + uy * EDGE_TRIM;
  const bx = b.x - ux * EDGE_TRIM;
  const by = b.y - uy * EDGE_TRIM;
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  const ox = -uy * k;
  const oy = ux * k;
  return {
    d: `M${String(ax)} ${String(ay)} Q ${String(mx + ox)} ${String(my + oy)} ${String(bx)} ${String(by)}`,
    labelX: mx + ox * 0.9,
    labelY: my + oy * 0.9,
  };
}

/** Per-stratum vertical emphasis when a single stratum is focused (mock values). */
export const STRATUM_OFFSET: ReadonlyMap<string, number> = new Map([
  ["generics", -12],
  ["triggers", -4],
  ["technology", 4],
  ["data", 12],
]);

/** Label distances below/above a glyph — wide shapes sit closer (mock `labelOffset`). */
const CLOSE_SHAPES = new Set(["roundrect", "subproc", "pill", "parallelogram", "tag"]);
export const labelOffset = (shape: string): number => (CLOSE_SHAPES.has(shape) ? 20 : 26);

/* ---- edge-label declutter (collision avoidance) ---- */

/** An edge label's axis-aligned box in viewBox units, centred on (x, y). */
export interface LabelBox {
  x: number;
  y: number;
  text: string;
}

const LABEL_CHAR_W = 6.2; // ~px per char at the 11.5px canvas font
const LABEL_PAD_X = 8;
const LABEL_H = 14;
/** Below this zoom the canvas is too dense for stacked labels — priority only. */
const LABEL_LOW_ZOOM = 0.7;

const overlaps = (a: LabelBox, aw: number, b: LabelBox, bw: number): boolean =>
  Math.abs(a.x - b.x) < (aw + bw) / 2 && Math.abs(a.y - b.y) < LABEL_H;

const boxWidth = (text: string): number => text.length * LABEL_CHAR_W + LABEL_PAD_X;

/**
 * Greedy label declutter: which edge labels to draw so they don't stack on top
 * of each other. `priority` indices (the selected node's edges) are always
 * kept; at low zoom only those show. Everything culled falls back to
 * hover-reveal, so no relationship type is ever lost — just quieted. Pure so it
 * carries a unit test (see model.test.ts) instead of inflating GraphCanvas.
 */
export function visibleLabelIndices(args: {
  boxes: readonly LabelBox[];
  priority: ReadonlySet<number>;
  zoom: number;
}): Set<number> {
  const { boxes, priority, zoom } = args;
  const kept: { index: number; box: LabelBox; w: number }[] = [];
  const place = (index: number, box: LabelBox): void => {
    kept.push({ index, box, w: boxWidth(box.text) });
  };
  // Selected-node labels win unconditionally — they're the ones being read.
  // (Priority indices come straight from the resolved edge list, so in-range.)
  for (const index of priority) place(index, boxes[index]);
  if (zoom >= LABEL_LOW_ZOOM) {
    boxes.forEach((box, i) => {
      if (priority.has(i)) return;
      const w = boxWidth(box.text);
      if (!kept.some((k) => overlaps(box, w, k.box, k.w))) place(i, box);
    });
  }
  return new Set(kept.map((k) => k.index));
}

/* ---- 3D strata layout (mock wave4c `w4cGraphData`) ---- */

/** One node placed in the 3D scene — positions pinned (`f*`) so no simulation runs. */
export interface Node3D {
  id: string;
  kind: string;
  stratum: string;
  name: string;
  x: number;
  y: number;
  z: number;
  fx: number;
  fy: number;
  fz: number;
}

/** One 3D link — `inferred` marks reasoner x-ray edges (drawn translucent). */
export interface Link3D {
  source: string;
  target: string;
  connector: string;
  inferred: boolean;
}

/** Generics float on top, Data sits at the base — each stratum is a band of shelves. */
export const SHELF_CENTER_Y: ReadonlyMap<string, number> = new Map([
  ["generics", 255],
  ["triggers", 85],
  ["technology", -85],
  ["data", -255],
]);
/** Vertical gap between two kind shelves inside one stratum band. */
export const SHELF_GAP = 26;
const SCALE_3D = 0.5; // 2D px → 3D units
const DEPTH_STRETCH = 0.8; // spread within-stratum rows into readable depth

/** One kind's shelf: its y level inside its stratum band. */
export interface KindShelf {
  kind: string;
  stratum: string;
  y: number;
}

/**
 * Every kind gets its own shelf (y level), grouped inside its stratum band and
 * centred on the band: shelf y = centre − (kindIndex − (n−1)/2) · SHELF_GAP,
 * where kindIndex is the kind's position among its stratum's kinds (schema order).
 */
export function kindShelves(kinds: Readonly<Record<string, KindMeta>>): KindShelf[] {
  const byStratum = new Map<string, string[]>();
  for (const [id, meta] of Object.entries(kinds)) {
    byStratum.set(meta.stratum, [...(byStratum.get(meta.stratum) ?? []), id]);
  }
  const shelves: KindShelf[] = [];
  for (const [stratum, ids] of byStratum) {
    const centre = SHELF_CENTER_Y.get(stratum) ?? 0;
    ids.forEach((kind, index) => {
      shelves.push({
        kind,
        stratum,
        y: centre - (index - (ids.length - 1) / 2) * SHELF_GAP,
      });
    });
  }
  return shelves;
}

/**
 * Lift the flat canvas into shelved 3D strata: x carries over, y becomes the
 * kind's shelf, z is the node's in-stratum depth centred on its layer. Ported
 * from mock 3d-strata-semiotics (`graphData`, shelves treatment).
 */
export function strata3DLayout(args: {
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
  kinds: Readonly<Record<string, KindMeta>>;
  inferredEdges?: readonly CanvasEdge[];
  showInferred?: boolean;
}): { nodes: Node3D[]; links: Link3D[] } {
  const kindMap = new Map(Object.entries(args.kinds));
  const stratumOf = (kind: string): string => kindMap.get(kind)?.stratum ?? "";
  const shelfY = new Map(kindShelves(args.kinds).map((s) => [s.kind, s.y]));
  const centreZ = new Map<string, number>();
  for (const sid of SHELF_CENTER_Y.keys()) {
    const ys = args.nodes.filter((n) => stratumOf(n.kind) === sid).map((n) => n.y);
    centreZ.set(sid, ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : VIEW_H / 2);
  }
  const nodes: Node3D[] = args.nodes.map((n) => {
    const stratum = stratumOf(n.kind);
    const x = (n.x - VIEW_W / 2) * SCALE_3D;
    const y = shelfY.get(n.kind) ?? 0;
    const z = (n.y - (centreZ.get(stratum) ?? VIEW_H / 2)) * SCALE_3D * DEPTH_STRETCH;
    return { id: n.id, kind: n.kind, stratum, name: n.name, x, y, z, fx: x, fy: y, fz: z };
  });
  const links: Link3D[] = args.edges.map((e) => ({
    source: e.source,
    target: e.target,
    connector: e.connector,
    inferred: false,
  }));
  if (args.showInferred === true)
    for (const e of args.inferredEdges ?? [])
      links.push({ source: e.source, target: e.target, connector: e.connector, inferred: true });
  return { nodes, links };
}

/** True when a node is greyed by the active kind/stratum/spotlight filters (3D dim). */
export function node3DDimmed(args: {
  kind: string;
  stratum: string;
  id: string;
  hiddenKinds: readonly string[];
  stratumFocus: string;
  spotlightIds: readonly string[] | null;
}): boolean {
  if (args.spotlightIds !== null) return !args.spotlightIds.includes(args.id);
  if (args.hiddenKinds.includes(args.kind)) return true;
  return args.stratumFocus !== "all" && args.stratum !== args.stratumFocus;
}
