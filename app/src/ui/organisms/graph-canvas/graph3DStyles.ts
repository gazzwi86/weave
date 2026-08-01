import type { Mesh } from "three";

import {
  node3DDimmed,
  type ConnectorMeta,
  type KindMeta,
  type Link3D,
  type Node3D,
  type StratumMeta,
} from "./model";
import { solidNodeObject } from "./solids3d";

const DIM_LINK = "rgba(110,120,145,0.05)";
const INFERRED_LINK = "rgba(167,139,250,0.55)";
const SOLID_LINK = "#5A6B8C";

const idOf = (ref: string | number | Node3D): string =>
  typeof ref === "object" ? ref.id : String(ref);

export interface Graph3DAccessors {
  /** The node's semiotic solid — colour/opacity/scale baked into the mesh. */
  nodeObject: (n: Node3D) => Mesh;
  nodeLabel: (n: Node3D) => string;
  linkColor: (l: Link3D) => string;
  linkLabel: (l: Link3D) => string;
  /** Stroke width — heavier for w2 connectors, thin when dimmed. */
  linkWidth: (l: Link3D) => number;
  /** Flowing particles = the system's glow language; lit on the selection + reasoner links. */
  linkParticles: (l: Link3D) => number;
}

export type Graph3DAccessorParams = Readonly<{
  n3d: readonly Node3D[];
  kinds: Readonly<Record<string, KindMeta>>;
  connectors: Readonly<Record<string, ConnectorMeta>>;
  strata: Readonly<Record<string, StratumMeta>>;
  hiddenKinds: readonly string[];
  hiddenConnectors: readonly string[];
  activeTags: readonly string[];
  stratumFocus: string;
  spotlightIds: readonly string[] | null;
  selectedId: string | null;
}>;

/** Shared dim test — pulled module-level so it counts against neither accessor's CC. */
const isDimmed = (n: Node3D, p: Graph3DAccessorParams): boolean =>
  node3DDimmed({
    kind: n.kind,
    stratum: n.stratum,
    id: n.id,
    tags: n.tags,
    hiddenKinds: p.hiddenKinds,
    activeTags: p.activeTags,
    stratumFocus: p.stratumFocus,
    spotlightIds: p.spotlightIds,
  });

/** Node styling accessors — solid mesh + hover label. Split from links to keep CC low. */
export function node3DAccessors(
  params: Graph3DAccessorParams,
): Pick<Graph3DAccessors, "nodeObject" | "nodeLabel"> {
  const { kinds, strata, selectedId } = params;
  const kindMap = new Map(Object.entries(kinds));
  const strataMap = new Map(Object.entries(strata));
  return {
    nodeObject: (n) =>
      solidNodeObject({
        kind: n.kind,
        name: n.name,
        meta: kindMap.get(n.kind),
        dimmed: isDimmed(n, params),
        selected: n.id === selectedId,
      }),
    nodeLabel: (n) =>
      `${n.name} — ${kindMap.get(n.kind)?.label ?? n.kind} · ${strataMap.get(n.stratum)?.label ?? n.stratum}`,
  };
}

/** Link styling accessors — colour/label/width/particles. Split from nodes to keep CC low. */
export function link3DAccessors(
  params: Graph3DAccessorParams,
): Pick<Graph3DAccessors, "linkColor" | "linkLabel" | "linkWidth" | "linkParticles"> {
  const { n3d, connectors, hiddenConnectors, selectedId } = params;
  const connMap = new Map(Object.entries(connectors));
  const byId = new Map(n3d.map((n) => [n.id, n]));
  const endDim = (ref: string | number | Node3D): boolean => {
    const n = byId.get(idOf(ref));
    return n === undefined || isDimmed(n, params);
  };
  const linkDim = (l: Link3D): boolean =>
    endDim(l.source) ||
    endDim(l.target) ||
    (!l.inferred && hiddenConnectors.includes(l.connector));
  const touchesSelected = (l: Link3D): boolean =>
    selectedId !== null &&
    (idOf(l.source) === selectedId || idOf(l.target) === selectedId);
  const weightOf = (l: Link3D): string => connMap.get(l.connector)?.weight ?? "";
  return {
    linkColor: (l) => {
      const hidden = !l.inferred && hiddenConnectors.includes(l.connector);
      if (endDim(l.source) || endDim(l.target) || hidden) return DIM_LINK;
      return l.inferred ? INFERRED_LINK : SOLID_LINK;
    },
    linkLabel: (l) =>
      l.inferred ? `⊨ ${l.connector}` : (connMap.get(l.connector)?.label ?? l.connector),
    linkWidth: (l) => {
      if (linkDim(l)) return 0.4;
      if (touchesSelected(l)) return 2.6;
      if (l.inferred) return 1;
      const w = weightOf(l);
      if (w === "w2") return 1.8;
      if (w === "w1") return 0.9;
      return 1.2;
    },
    linkParticles: (l) => {
      if (linkDim(l)) return 0;
      if (touchesSelected(l)) return 4;
      return l.inferred ? 3 : 0;
    },
  };
}

/**
 * The 3d-force-graph style accessors, pulled out of Graph3D so their branch
 * logic (dim/spotlight/hidden colouring) lives in small pure functions instead
 * of aggregating into the component's cyclomatic complexity. Behaviour is 1:1
 * with the former inline arrows; now just composes the node + link accessor sets.
 */
export function graph3DAccessors(params: Graph3DAccessorParams): Graph3DAccessors {
  return { ...node3DAccessors(params), ...link3DAccessors(params) };
}
