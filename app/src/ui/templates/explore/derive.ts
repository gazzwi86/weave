import type { CanvasEdge, StratumMeta } from "@ui/organisms/graph-canvas/model";

import { expandCurie } from "@/lib/iri";
import type { AskResponse } from "@/lib/schemas/ask";
import type { QueryResponse } from "@/lib/schemas/query";

import type { ExploreAskAnswer, ExploreGraphData, ExploreNode, WikiRef } from "./types";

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

/** Plural without a helper library and without "1 bindings". */
const count = (n: number, noun: string): string =>
  `${String(n)} ${noun}${n === 1 ? "" : "s"}`;

/** The trailing "N matching entities highlighted" clause, or nothing when none are. */
function highlightClause(lit: number): string {
  if (lit === 0) return "";
  const noun = lit === 1 ? "entity" : "entities";
  return ` ${String(lit)} matching ${noun} highlighted on the canvas.`;
}

/** What the result pane on /ask says about a shape, in one line for the canvas. */
function sentenceFor(result: QueryResponse | undefined, lit: number): string {
  if (result === undefined) return "The generated query could not run.";
  const highlighted = highlightClause(lit);
  if (result.form === "ASK")
    return `The store evaluated the pattern against the published graph: ${result.boolean === true ? "yes" : "no"}.`;
  if (result.form === "SELECT") {
    const rows = result.rows?.length ?? 0;
    if (rows === 0) return "No bindings — the query matched nothing.";
    return `${count(rows, "binding")} from the published graph.${highlighted}`;
  }
  const triples = result.triples?.length ?? 0;
  if (triples === 0) return "No triples — the query described nothing.";
  return `${count(triples, "triple")} — the neighbourhood as the store holds it.${highlighted}`;
}

/** Every lexical value a result carries, whatever shape it came back in. */
function resultValues(result: QueryResponse | undefined): string[] {
  if (result === undefined) return [];
  return [
    ...(result.rows ?? []).flatMap((row) => Object.values(row)),
    ...(result.triples ?? []).flatMap((t) => [t.s, t.o]),
  ];
}

/**
 * A real `POST /api/v1/ask` answer, as the canvas shows it: the same sentence
 * the /ask result pane would write for that shape, a chip per canvas entity the
 * result actually named, and the generated SPARQL verbatim. Nothing here is
 * invented — an empty result says so, and a query that could not run says that.
 */
export function askAnswerFromResult(
  response: AskResponse,
  graph: ExploreGraphData,
): ExploreAskAnswer {
  const nodeByIri = new Map(graph.nodes.map((n) => [expandCurie(n.iri), n]));
  const kindMap = new Map(Object.entries(graph.kinds));
  const matched = new Map<string, ExploreNode>();
  for (const value of resultValues(response.result)) {
    const node = nodeByIri.get(value);
    if (node !== undefined) matched.set(node.id, node);
  }
  const nodes = [...matched.values()];
  return {
    sentence: sentenceFor(response.result, nodes.length),
    chips: nodes.map((node) => ({
      label: node.name,
      color: `var(--color-stratum-${kindMap.get(node.kind)?.stratum ?? "generics"})`,
    })),
    sparql: response.sparql,
    spotlightIds: nodes.map((node) => node.id),
  };
}
