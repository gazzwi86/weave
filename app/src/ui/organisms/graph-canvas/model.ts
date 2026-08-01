/**
 * Graph-canvas model — shared types + pure geometry for the Explore canvas.
 * The UI layer declares its own structural types so organisms stay decoupled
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
  /** Free-form labels — the legend's tag rows filter on them. */
  tags?: readonly string[];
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

/* ---- source layout space (mock viewBox 0 0 1240 800) ---- */
export const VIEW_W = 1240;
export const VIEW_H = 800;

/* ---- 3D strata layout (prototype.html, shelves) ---- */

/** One node placed in the 3D scene — positions pinned (`f*`) so no simulation runs. */
export interface Node3D {
  id: string;
  kind: string;
  stratum: string;
  name: string;
  tags?: readonly string[];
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
 * from prototype.html (`graphData`, shelves treatment).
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
    return {
      id: n.id,
      kind: n.kind,
      stratum,
      name: n.name,
      tags: n.tags,
      x,
      y,
      z,
      fx: x,
      fy: y,
      fz: z,
    };
  });
  const links: Link3D[] = args.edges.map((e) => ({
    source: e.source,
    target: e.target,
    connector: e.connector,
    inferred: false,
  }));
  if (args.showInferred === true)
    for (const e of args.inferredEdges ?? [])
      links.push({
        source: e.source,
        target: e.target,
        connector: e.connector,
        inferred: true,
      });
  return { nodes, links };
}

/** True when a node is greyed by the active kind/stratum/tag/spotlight filters (3D dim). */
export function node3DDimmed(args: {
  kind: string;
  stratum: string;
  id: string;
  tags?: readonly string[];
  hiddenKinds: readonly string[];
  /** Toggled legend tags — match ANY: a node showing needs one of them. */
  activeTags?: readonly string[];
  stratumFocus: string;
  spotlightIds: readonly string[] | null;
}): boolean {
  if (args.spotlightIds !== null) return !args.spotlightIds.includes(args.id);
  if (args.hiddenKinds.includes(args.kind)) return true;
  const active = args.activeTags ?? [];
  if (active.length > 0 && !(args.tags ?? []).some((t) => active.includes(t)))
    return true;
  return args.stratumFocus !== "all" && args.stratum !== args.stratumFocus;
}
