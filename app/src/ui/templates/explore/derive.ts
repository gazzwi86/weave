import type { CanvasEdge, StratumMeta } from "@ui/organisms/graph-canvas/model";

import type { ExploreAskAnswer, ExploreGraphData, WikiRef } from "./types";

/**
 * Pure derivation helpers shared by the Explore route container and the
 * template stories — every displayed number/sentence traces back to the same
 * dataset the canvas renders (binding data-integrity rule).
 */

/** The BFF strata carry no colors — assign the stratum hue tokens. */
export function withStratumColors(
  strata: Readonly<Record<string, { label: string; description?: string }>>,
): Record<string, StratumMeta> {
  return Object.fromEntries(
    Object.entries(strata).map(([id, s]) => [
      id,
      { label: s.label, description: s.description, color: `var(--color-stratum-${id})` },
    ]),
  );
}

export interface TermSlice {
  term: string;
  definition: string;
  status: string;
  entities: readonly string[];
}

/** nodeId → "Defined as: …" badge/inspector tip, from the glossary slice. */
export function termTipsFrom(terms: readonly TermSlice[]): Record<string, string> {
  const tips = new Map<string, string>();
  for (const t of terms) {
    const suffix = t.status === "unconfirmed" ? " (unconfirmed)" : "";
    const line = `Defined as: ${t.term}${suffix} — ${t.definition}`;
    for (const id of t.entities) {
      const existing = tips.get(id);
      tips.set(id, existing === undefined ? line : `${existing}\n\n${line}`);
    }
  }
  return Object.fromEntries(tips);
}

export interface WikiPageSlice {
  id: string;
  title: string;
  entities?: readonly string[];
}

/** nodeId → wiki page reference (first page linking the entity wins). */
export function wikiIndexFrom(pages: readonly WikiPageSlice[]): Record<string, WikiRef> {
  const index = new Map<string, WikiRef>();
  for (const page of pages) {
    for (const id of page.entities ?? []) {
      if (!index.has(id)) index.set(id, { id: page.id, title: page.title });
    }
  }
  return Object.fromEntries(index);
}

const edgeKey = (e: CanvasEdge): string => `${e.source}|${e.connector}|${e.target}`;

/**
 * Reasoner x-ray, mock-style: two shallow inference rules over the asserted
 * edges. A influences B ∘ B (manages|composed) C ⇒ A influences C, and
 * A owns B ∘ B composed C ⇒ A owns C — minus anything already asserted.
 * ponytail: a real reasoner replaces this; the toggle only needs a flagged set.
 */
export function inferredEdgesFrom(edges: readonly CanvasEdge[]): CanvasEdge[] {
  const asserted = new Set(edges.map(edgeKey));
  const out = new Map<string, CanvasEdge>();
  const chain = (first: string, second: readonly string[], via: string) => {
    for (const a of edges.filter((e) => e.connector === first)) {
      for (const b of edges.filter(
        (e) => e.source === a.target && second.includes(e.connector),
      )) {
        const edge: CanvasEdge = { source: a.source, target: b.target, connector: via };
        const key = edgeKey(edge);
        if (!asserted.has(key)) out.set(key, edge);
      }
    }
  };
  chain("influences", ["manages", "composed"], "influences");
  chain("owns", ["composed"], "owns");
  return [...out.values()];
}

const FALLBACK_ANSWER: ExploreAskAnswer = {
  question: "what depends on this model?",
  sentence: "Nothing is modelled yet — add an entity to start asking questions.",
  chips: [],
  sparql: "",
  spotlightIds: [],
};

/**
 * The canned "what depends on X?" answer, derived from the live edge list:
 * neighbour count, per-connector groupings, chips and the spotlight set.
 */
export function askAnswerFrom(
  graph: ExploreGraphData,
  focusName = "Square POS",
): ExploreAskAnswer {
  const focus =
    graph.nodes.find((n) => n.name === focusName) ?? graph.nodes.at(0);
  if (focus === undefined) return FALLBACK_ANSWER;
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const connMap = new Map(Object.entries(graph.connectors));
  const kindMap = new Map(Object.entries(graph.kinds));
  const incident = graph.edges.filter(
    (e) => e.source === focus.id || e.target === focus.id,
  );
  const byConnector = new Map<string, string[]>();
  const neighborIds: string[] = [];
  for (const edge of incident) {
    const otherId = edge.source === focus.id ? edge.target : edge.source;
    const other = nodeById.get(otherId);
    if (other === undefined) continue;
    if (!neighborIds.includes(otherId)) neighborIds.push(otherId);
    const label = connMap.get(edge.connector)?.label ?? edge.connector;
    const names = byConnector.get(label) ?? [];
    if (!names.includes(other.name)) names.push(other.name);
    byConnector.set(label, names);
  }
  const parts = [...byConnector.entries()]
    .map(([label, names]) => `${label}: ${names.join(", ")}`)
    .join(" · ");
  const chips = neighborIds.flatMap((id) => {
    const node = nodeById.get(id);
    if (node === undefined) return [];
    const stratum = kindMap.get(node.kind)?.stratum ?? "generics";
    return [{ label: node.name, color: `var(--color-stratum-${stratum})` }];
  });
  return {
    question: `what depends on ${focus.name}?`,
    sentence: `${String(neighborIds.length)} entities are directly linked to ${focus.name} — ${parts}. Matching nodes are highlighted on the canvas.`,
    chips,
    sparql: `SELECT ?entity WHERE {\n  GRAPH ?g {\n    { ${focus.iri} ?rel ?entity }\n    UNION { ?entity ?rel ${focus.iri} }\n  }\n}`,
    spotlightIds: [focus.id, ...neighborIds],
  };
}
