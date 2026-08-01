import type {
  CanvasEdge,
  CanvasNode,
  ConnectorMeta,
  KindMeta,
  StratumMeta,
} from "@ui/organisms/graph-canvas/model";

/** One custom-property definition carried by a type (mirrors BFF `PropertyDef`). */
export interface CustomPropertyDef {
  key: string;
  label: string;
  kind: "text" | "number" | "enum" | "boolean" | "date";
  required: boolean;
  options?: string[];
}

/**
 * KindMeta as the drawer/legend see it — custom-prop defs ride along opaquely.
 * Local type alias + optional field, not an edit to KindMeta itself: custom-props
 * were built while model.ts/GraphCanvas.tsx/ExploreTemplate.tsx were hard-owned by
 * a concurrent agent, so extending via optional fields on a local alias (relying
 * on structural compatibility with `Record<string, KindMeta>`) was how new node/kind
 * shape got added with zero changes to those three files. Same precedent applies
 * to any future node/kind shape extension.
 */
export type ExploreKindMeta = KindMeta & {
  properties?: readonly CustomPropertyDef[];
};

/** Canvas node + the inspector's property fields (BFF `GraphNode` is compatible). */
export interface ExploreNode extends CanvasNode {
  iri: string;
  status: string;
  updated: string;
  updatedBy: string;
  domain: string;
  description?: string;
  /** Custom-property values keyed by the type's PropertyDef.key. */
  values?: Readonly<Record<string, string | undefined>>;
}

export interface ExploreGraphData {
  strata: Readonly<Record<string, StratumMeta>>;
  kinds: Readonly<Record<string, KindMeta>>;
  connectors: Readonly<Record<string, ConnectorMeta>>;
  nodes: readonly ExploreNode[];
  edges: readonly CanvasEdge[];
}

export interface ExploreVersion {
  id: string;
  publishedAt: string;
  by: string;
  current: boolean;
}

/** KPI-strip numbers — derived server-side / by the container, never typed in. */
export interface ExploreStats {
  entities: number;
  relations: number;
  violations: number;
  warnings: number;
}

export interface WikiRef {
  id: string;
  title: string;
}

/**
 * A real `POST /api/v1/ask` answer, reduced to what the canvas panel shows:
 * `askAnswerFromResult` (derive.ts) builds every member from the response and the
 * rendered graph, so the chips and the spotlight can only name entities that are
 * actually on the canvas.
 */
export interface ExploreAskAnswer {
  sentence: string;
  chips: readonly { label: string; color: string }[];
  sparql: string;
  spotlightIds: readonly string[];
}

export interface NewEntityInput {
  name: string;
  kind: string;
  domain: string;
  description: string;
  /** Custom-property values collected from the picked type's defined props. */
  values?: Record<string, string>;
  /** Free-form labels, zero to many — staged as weave:tag triples. */
  tags?: readonly string[];
}

export interface NewRelationshipInput {
  source: string;
  connector: string;
  target: string;
}
