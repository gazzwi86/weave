/**
 * Canvas drafts, both directions — the pure half of "Add to draft" (2026-07-31).
 *
 * A drafted entity or relationship IS a staged proposal change (.SPEC.md §4: one
 * mutation grammar, nothing writes the published graph directly), so this module
 * only translates: a drawer's input becomes the `POST /proposals/{id}/changes`
 * body, and the changes that come back become canvas nodes and edges. The state
 * lives in Postgres on a proposal branch, which is the whole point — the previous
 * implementation kept it in a `useState` and a reload threw it away.
 *
 * The delta is STATED, not derived (`NewChange.triples`, the P5 grammar the ingest
 * extractor already uses). Deriving it would lose the drawer's Domain and custom
 * property values, which the four display strings have nowhere to carry.
 */
import type { CanvasEdge } from "@ui/organisms/graph-canvas/model";

import {
  B,
  connectorIri,
  entityIri,
  expandCurie,
  kindIri,
  RDF,
  RDFS,
  slug,
  W,
} from "@/lib/iri";
import type { GraphNode } from "@/lib/schemas/graph";
import type {
  NewChange,
  ProposalChange,
  StagedTerm,
  StagedTriple,
} from "@/lib/schemas/proposals";

import type { NewEntityInput, NewRelationshipInput } from "./types";

const lit = (value: string): StagedTerm => ({ type: "literal", value });
const ref = (value: string): StagedTerm => ({ type: "iri", value });

/**
 * The canvas id a drafted entity gets. Prefixed, so it can never collide with a
 * published `weave:nodeId` and so the origin of the row stays readable after a
 * merge. ponytail: the prefix survives the merge — rename the id at merge time
 * the day a stable post-merge id matters more than a legible provenance hint.
 */
export const draftNodeId = (name: string): string => `draft-${slug(name)}`;

/** Placed near the canvas centre, fanned by position so drafts don't stack. */
function place(index: number): { x: number; y: number } {
  return { x: 620 + (index % 3) * 90, y: 400 + Math.floor(index / 3) * 70 };
}

/** The drawer's new entity, as a staged ADD carrying every field it collected. */
export function entityChange(input: NewEntityInput): NewChange {
  const subject = entityIri(input.kind, input.name);
  const add = (p: string, o: StagedTerm): StagedTriple => ({
    op: "add",
    s: subject,
    p,
    o,
  });
  const note =
    input.description === ""
      ? `${input.name} — drafted on the canvas, waiting for review.`
      : input.description;
  return {
    entity: input.name,
    kind: input.kind,
    tag: "ADD",
    note,
    triples: [
      add(`${RDF}type`, ref(kindIri(input.kind))),
      add(`${W}nodeId`, lit(draftNodeId(input.name))),
      add(`${RDFS}label`, lit(input.name)),
      add(`${RDFS}comment`, lit(note)),
      add(`${W}status`, lit("draft")),
      add(`${W}domain`, lit(input.domain)),
      ...(input.tags ?? []).map((tag) => add(`${W}tag`, lit(tag))),
      // Custom-property values live in the bellbird namespace with literal
      // objects — exactly what the VALUES pivot (store/triples.ts) reads back.
      ...Object.entries(input.values ?? {}).flatMap(([key, value]) =>
        value === "" ? [] : [add(`${B}${key}`, lit(value))],
      ),
    ],
  };
}

/** A node the relationship drawer can name — published or already drafted. */
export interface EndpointRef {
  id: string;
  name: string;
  iri: string;
}

/**
 * The drawer's new relationship, as ONE stated triple `source connector target`.
 * `null` when an endpoint is not on the canvas: there is no IRI to point at, and
 * inventing one would stage a fact about nothing.
 */
export function relationshipChange(
  input: NewRelationshipInput,
  nodes: readonly EndpointRef[],
  connectorLabel: string,
): NewChange | null {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const source = byId.get(input.source);
  const target = byId.get(input.target);
  if (source === undefined || target === undefined) return null;
  return {
    entity: source.name,
    kind: connectorLabel,
    tag: "ADD",
    note: `${source.name} — ${connectorLabel} → ${target.name}`,
    triples: [
      {
        op: "add",
        s: expandCurie(source.iri),
        p: connectorIri(input.connector),
        o: ref(expandCurie(target.iri)),
      },
    ],
  };
}

const literalAt = (
  by: ReadonlyMap<string, StagedTerm>,
  predicate: string,
): string | undefined => {
  const term = by.get(predicate);
  return term?.type === "literal" ? term.value : undefined;
};

/**
 * The staged entity a change describes, or `null` when it describes something
 * else (a relationship, a wiki page, a retraction). `weave:nodeId` is the tell:
 * it is the predicate that puts a subject in the canvas's node list at all.
 */
function draftNodeOf(
  adds: readonly StagedTriple[],
  change: ProposalChange,
  index: number,
): GraphNode | null {
  const by = new Map(adds.map((t) => [t.p, t.o]));
  const id = literalAt(by, `${W}nodeId`);
  if (id === undefined) return null;
  // Multi-valued: the map above keeps one term per predicate, so tags are
  // collected off the full triple list instead.
  const tags = adds.flatMap((t) =>
    t.p === `${W}tag` && t.o.type === "literal" ? [t.o.value] : [],
  );
  const subject = adds[0].s;
  const values = Object.fromEntries(
    adds.flatMap((t) =>
      t.p.startsWith(B) && !t.p.slice(B.length).includes("/") && t.o.type === "literal"
        ? [[t.p.slice(B.length), t.o.value] as const]
        : [],
    ),
  );
  return {
    id,
    iri: subject.startsWith(B) ? `bellbird:${subject.slice(B.length)}` : subject,
    // `kind` and `status` are enums in the contract but arbitrary strings on the
    // wire (a custom type mints a kind id outside `KindIdSchema`), so the assertion
    // states what the response already does rather than adding a new assumption.
    kind: change.kind as GraphNode["kind"],
    name: literalAt(by, `${RDFS}label`) ?? change.entity,
    ...place(index),
    status: (literalAt(by, `${W}status`) ?? "draft") as GraphNode["status"],
    updated: "Staged",
    updatedBy: "You",
    domain: literalAt(by, `${W}domain`) ?? "Company-wide",
    description: literalAt(by, `${RDFS}comment`),
    values: Object.keys(values).length > 0 ? values : undefined,
    tags: tags.length > 0 ? tags : undefined,
  };
}

/** A published node, as the IRI→id map an edge's endpoints resolve through. */
export interface NodeRef {
  id: string;
  iri: string;
}

export interface CanvasDrafts {
  nodes: readonly GraphNode[];
  edges: readonly CanvasEdge[];
}

const EMPTY: CanvasDrafts = { nodes: [], edges: [] };

/**
 * The unmerged changes of one proposal, as canvas nodes and edges.
 *
 * A connector predicate is `bellbird:{id}` with an IRI object; a custom property
 * is `bellbird:{key}` with a LITERAL one, and an entity IRI has a `/` in its local
 * part — so the three never collide. An edge whose endpoints are not on the canvas
 * is dropped rather than drawn to nowhere.
 */
export function draftsFrom(
  changes: readonly ProposalChange[],
  published: readonly NodeRef[],
): CanvasDrafts {
  const nodes: GraphNode[] = [];
  const links: StagedTriple[] = [];
  for (const change of changes) {
    const adds = (change.triples ?? []).filter((t) => t.op === "add");
    if (adds.length === 0) continue;
    const node = draftNodeOf(adds, change, nodes.length);
    if (node === null) links.push(...adds);
    else nodes.push(node);
  }
  if (nodes.length === 0 && links.length === 0) return EMPTY;
  const idByIri = new Map(
    [...published, ...nodes].map((n) => [expandCurie(n.iri), n.id] as const),
  );
  const edges = new Map<string, CanvasEdge>();
  for (const t of links) {
    if (t.o.type !== "iri" || !t.p.startsWith(B)) continue;
    const connector = t.p.slice(B.length);
    if (connector.includes("/")) continue;
    const source = idByIri.get(t.s);
    const target = idByIri.get(t.o.value);
    if (source === undefined || target === undefined) continue;
    edges.set(`${source}|${connector}|${target}`, { source, target, connector });
  }
  return { nodes, edges: [...edges.values()] };
}
