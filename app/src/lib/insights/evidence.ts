/**
 * The deterministic half of Insights: what the corpus already says, gathered in code
 * so the model never sees the whole graph and can only cite something real.
 *
 * Four sources, one function each: the published graph (SPARQL on the read-only
 * oxigraph projection), the wiki, ingested documents and interview claims. Every line
 * carries the ref a card cites it by, and `refs` is the closed set
 * `suggest.ts` checks a model's citations against.
 *
 * ponytail: FOUR SPARQL queries, then every signal derived in JS from their rows. One
 * query per signal would be six more round trips over the same ~40 entities, and the
 * near-duplicate scan has to happen in JS regardless (SPARQL has no edit distance).
 * Ceiling: the label scan is O(n²) and the whole graph is read into memory. Upgrade
 * path when the graph outgrows a few thousand entities: a trigram index in Postgres
 * (`pg_trgm`) for the duplicate pass, and per-signal SPARQL with its own LIMIT.
 */
import type { Store } from "oxigraph";

import { getPool, type Executor } from "../db/pool";
import type { InsightCitationSource } from "../schemas/insights";
import { getStore, query } from "../sparql/store";
import { MAIN_GRAPH, RDFS, W } from "../store/triples";

/** One fact the model may cite, with the ref it must cite it by. */
export interface EvidenceLine {
  source: InsightCitationSource;
  ref: string;
  label: string;
  /** Why this line is in the pack — the signal that surfaced it. */
  note: string;
}

export interface EvidencePack {
  graph: EvidenceLine[];
  wiki: EvidenceLine[];
  documents: EvidenceLine[];
  claims: EvidenceLine[];
  /** Every ref a card may cite. A citation outside this set is a fabrication. */
  refs: Set<string>;
  /** Entity IRI to its row — what a promoted link change is allowed to join. */
  entities: Map<string, EntityRow>;
  /** `weave:connectorId` values a promoted link change may use. */
  connectors: Map<string, string>;
  /** `weave:kindId` values a promoted new-entity change may use. */
  kinds: Set<string>;
}

/** Per-signal cap. The pack is bounded by construction, not by trusting the graph. */
const PER_SIGNAL = 8;

const PREFIXES = `PREFIX rdfs: <${RDFS}>
PREFIX weave: <${W}>`;

const ENTITIES_SPARQL = `${PREFIXES}
SELECT ?e ?nodeId ?label ?comment ?kindId WHERE {
  GRAPH <${MAIN_GRAPH}> {
    ?e weave:nodeId ?nodeId ; rdfs:label ?label .
    OPTIONAL { ?e rdfs:comment ?comment }
    OPTIONAL { ?e a ?class . ?class weave:kindId ?kindId }
  }
}`;

const EDGES_SPARQL = `${PREFIXES}
SELECT DISTINCT ?s ?connectorId ?o WHERE {
  GRAPH <${MAIN_GRAPH}> {
    ?s ?p ?o .
    ?p weave:connectorId ?connectorId .
    ?s weave:nodeId ?sid .
    ?o weave:nodeId ?oid .
  }
}`;

const VOCAB_SPARQL = `${PREFIXES}
SELECT ?id ?label ?what WHERE {
  GRAPH <${MAIN_GRAPH}> {
    { ?x weave:connectorId ?id . BIND("connector" AS ?what) }
    UNION
    { ?x weave:kindId ?id . BIND("kind" AS ?what) }
    ?x rdfs:label ?label .
  }
}`;

type Row = Map<string, { value: string }>;

const rowsOf = (sparql: string, store: Store): Row[] => {
  const result = query(sparql, store);
  return Array.isArray(result) ? (result as Row[]) : [];
};

const cell = (row: Row, name: string): string | undefined => row.get(name)?.value;

/** Lowercase, letters and digits only — "Cash-up" and "cash up" collapse to one key. */
export function normaliseLabel(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** Levenshtein distance, iterative single-row. Small strings only (entity labels). */
function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      next[j] = Math.min(
        prev[j] + 1,
        next[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = next;
  }
  return prev[b.length];
}

/**
 * True when two labels are close enough to be worth a human look. Short strings are
 * excluded because at four characters one edit is already a different word ("Bin" and
 * "Bar" score 0.67, which is noise, not a duplicate).
 */
export function nearDuplicate(a: string, b: string): boolean {
  const x = normaliseLabel(a);
  const y = normaliseLabel(b);
  if (x === y) return x.length >= 5;
  if (x.length < 5 || y.length < 5) return false;
  return 1 - editDistance(x, y) / Math.max(x.length, y.length) >= 0.82;
}

export interface EntityRow {
  iri: string;
  nodeId: string;
  label: string;
  described: boolean;
  kindId: string | null;
}

function readEntities(store: Store): EntityRow[] {
  const byIri = new Map<string, EntityRow>();
  for (const row of rowsOf(ENTITIES_SPARQL, store)) {
    const iri = cell(row, "e");
    const nodeId = cell(row, "nodeId");
    const label = cell(row, "label");
    if (iri === undefined || nodeId === undefined || label === undefined) continue;
    // OPTIONAL fans a subject into several rows; collapse back, keeping any answer.
    const found = byIri.get(iri);
    const merged: EntityRow = found ?? {
      iri,
      nodeId,
      label,
      described: false,
      kindId: null,
    };
    merged.described ||= cell(row, "comment") !== undefined;
    merged.kindId ??= cell(row, "kindId") ?? null;
    byIri.set(iri, merged);
  }
  return [...byIri.values()];
}

const entityLine = (e: EntityRow, note: string): EvidenceLine => ({
  source: "entity",
  ref: e.iri,
  label: e.label,
  note,
});

/** Which entities are ever the subject of a connector, and which ever the object. */
function readEdgeEnds(store: Store): { outgoing: Set<string>; incoming: Set<string> } {
  const outgoing = new Set<string>();
  const incoming = new Set<string>();
  for (const row of rowsOf(EDGES_SPARQL, store)) {
    const s = cell(row, "s");
    const o = cell(row, "o");
    if (s !== undefined) outgoing.add(s);
    if (o !== undefined) incoming.add(o);
  }
  return { outgoing, incoming };
}

/** The declared vocabulary: connector ids and kind ids, each with its label. */
function readVocabulary(store: Store): {
  connectors: Map<string, string>;
  kindLabels: Map<string, string>;
} {
  const connectors = new Map<string, string>();
  const kindLabels = new Map<string, string>();
  for (const row of rowsOf(VOCAB_SPARQL, store)) {
    const id = cell(row, "id");
    const label = cell(row, "label");
    if (id === undefined || label === undefined) continue;
    if (cell(row, "what") === "connector") connectors.set(id, label);
    else kindLabels.set(id, label);
  }
  return { connectors, kindLabels };
}

/** Types nobody instantiated, and types only one or two things use. */
function kindLines(
  entities: readonly EntityRow[],
  kindLabels: ReadonlyMap<string, string>,
): EvidenceLine[] {
  const countByKind = new Map<string, number>();
  for (const e of entities) {
    if (e.kindId !== null)
      countByKind.set(e.kindId, (countByKind.get(e.kindId) ?? 0) + 1);
  }
  return [...kindLabels]
    .slice(0, PER_SIGNAL * 2)
    .filter(([kindId]) => (countByKind.get(kindId) ?? 0) <= 2)
    .map(([kindId, kindLabel]) => {
      const count = countByKind.get(kindId) ?? 0;
      const only = `a declared type with only ${String(count)} instance(s)`;
      return {
        source: "entity" as const,
        ref: kindId,
        label: kindLabel,
        note: count === 0 ? "a declared type with no instances" : only,
      };
    });
}

/** ponytail: O(n²) over entity labels. The upgrade path is in the file header. */
function duplicateLines(entities: readonly EntityRow[]): EvidenceLine[] {
  const lines: EvidenceLine[] = [];
  for (let i = 0; i < entities.length && lines.length < PER_SIGNAL; i += 1) {
    for (let j = i + 1; j < entities.length && lines.length < PER_SIGNAL; j += 1) {
      if (!nearDuplicate(entities[i].label, entities[j].label)) continue;
      const other = `"${entities[j].label}" (${entities[j].iri})`;
      lines.push(entityLine(entities[i], `label is close to ${other}`));
    }
  }
  return lines;
}

/** Graph signals: orphans, one-way entities, thin and unused kinds, near-duplicates. */
export function graphEvidence(store: Store = getStore()): {
  lines: EvidenceLine[];
  rows: EntityRow[];
  connectors: Map<string, string>;
  kinds: Set<string>;
} {
  const entities = readEntities(store);
  const { outgoing, incoming } = readEdgeEnds(store);
  const { connectors, kindLabels } = readVocabulary(store);
  const take = (keep: (e: EntityRow) => boolean, note: string): EvidenceLine[] =>
    entities
      .filter(keep)
      .slice(0, PER_SIGNAL)
      .map((e) => entityLine(e, note));

  return {
    lines: [
      ...take(
        (e) => !outgoing.has(e.iri) && !incoming.has(e.iri),
        "connects to nothing in the model",
      ),
      ...take(
        (e) => incoming.has(e.iri) && !outgoing.has(e.iri),
        "other entities point at it, it points at nothing",
      ),
      ...take((e) => !e.described, "carries no description"),
      ...kindLines(entities, kindLabels),
      ...duplicateLines(entities),
    ],
    rows: entities,
    connectors,
    kinds: new Set(kindLabels.keys()),
  };
}

// A wiki page names the entities it is about in `frontmatter->'resource'` (short node
// ids, see contradictions.ts). A page with an empty list is prose nothing typed points at.
const WIKI_SQL = `
  SELECT p.path,
         COALESCE(jsonb_array_length(p.frontmatter->'resource'), 0) AS links,
         left(p.body, 240) AS excerpt
  FROM wiki_page p
  ORDER BY links ASC, p.path ASC
  LIMIT $1`;

const WIKI_RESOURCES_SQL = `
  SELECT DISTINCT jsonb_array_elements_text(p.frontmatter->'resource') AS node_id
  FROM wiki_page p WHERE jsonb_typeof(p.frontmatter->'resource') = 'array'`;

export async function wikiEvidence(x: Executor = getPool()): Promise<EvidenceLine[]> {
  const { rows } = await x.query<{ path: string; links: number; excerpt: string }>(
    WIKI_SQL,
    [PER_SIGNAL],
  );
  return rows.map((r) => ({
    source: "wiki" as const,
    ref: r.path,
    label: r.path,
    note:
      r.links === 0
        ? `names no entity. Opening text: ${r.excerpt}`
        : `covers ${String(r.links)} entity(ies). Opening text: ${r.excerpt}`,
  }));
}

/** Node ids some wiki page claims to be about — used to find undocumented entities. */
export async function documentedNodeIds(x: Executor = getPool()): Promise<Set<string>> {
  const { rows } = await x.query<{ node_id: string }>(WIKI_RESOURCES_SQL);
  return new Set(rows.map((r) => r.node_id));
}

// A change extracted from a document that never reached 'accepted' is a candidate fact
// the corpus dropped — the review budget said no, or nobody looked.
const DOCUMENT_SQL = `
  SELECT d.id, d.filename, c.seq, c.status, c.payload->>'note' AS note,
         c.review_note AS review_note
  FROM ingest_document d
  JOIN proposal_change c ON c.proposal_id = d.proposal_id
  WHERE c.status <> 'accepted'
  ORDER BY d.created_at DESC, c.seq ASC
  LIMIT $1`;

export async function documentEvidence(x: Executor = getPool()): Promise<EvidenceLine[]> {
  const { rows } = await x.query<{
    id: string;
    filename: string;
    seq: number;
    status: string;
    note: string | null;
    review_note: string | null;
  }>(DOCUMENT_SQL, [PER_SIGNAL * 2]);
  return rows.map((r) => ({
    source: "document" as const,
    ref: r.id,
    label: r.filename,
    note: `change ${String(r.seq)} is ${r.status}: ${r.note ?? "(no sentence)"}${
      r.review_note === null ? "" : ` — reason: ${r.review_note}`
    }`,
  }));
}

// A claim that never got confirmed never became a term or a triple. The utterance is
// the transcript evidence behind it (interview_claim has exactly one, 0012_interviews).
const CLAIM_SQL = `
  SELECT c.id::text AS id, c.text, c.status, c.note, c.technique,
         u.text AS said, u.speaker_name AS speaker
  FROM interview_claim c
  JOIN interview_utterance u ON u.id = c.utterance_id
  WHERE c.status <> 'confirmed'
  ORDER BY c.id DESC
  LIMIT $1`;

export async function claimEvidence(x: Executor = getPool()): Promise<EvidenceLine[]> {
  const { rows } = await x.query<{
    id: string;
    text: string;
    status: string;
    note: string | null;
    technique: string;
    said: string;
    speaker: string | null;
  }>(CLAIM_SQL, [PER_SIGNAL * 2]);
  return rows.map((r) => {
    const who = r.speaker ?? "The expert";
    const tail = r.note === null ? "" : ` — note: ${r.note}`;
    return {
      source: "claim" as const,
      ref: r.id,
      label: r.text,
      note: `${r.status} claim from a ${r.technique} session. ${who} said: "${r.said}"${tail}`,
    };
  });
}

/** Gathers all four sources into one bounded pack. */
export async function gatherEvidence(
  x: Executor = getPool(),
  store: Store = getStore(),
): Promise<EvidencePack> {
  const { lines, rows, connectors, kinds } = graphEvidence(store);
  const [wiki, documented, documents, claims] = await Promise.all([
    wikiEvidence(x),
    documentedNodeIds(x),
    documentEvidence(x),
    claimEvidence(x),
  ]);
  const graph = [
    ...lines,
    ...rows
      .filter((e) => !documented.has(e.nodeId))
      .slice(0, PER_SIGNAL)
      .map((e) => ({
        source: "entity" as const,
        ref: e.iri,
        label: e.label,
        note: "no wiki page is about it",
      })),
  ];
  const entities = new Map(rows.map((e) => [e.iri, e]));
  const all = [...graph, ...wiki, ...documents, ...claims];
  return {
    graph,
    wiki,
    documents,
    claims,
    refs: new Set(all.map((line) => line.ref)),
    entities,
    connectors,
    kinds,
  };
}

/** The pack as prompt text. One line per fact, ref first so a citation is copyable. */
export function renderEvidence(lines: readonly EvidenceLine[]): string {
  if (lines.length === 0) return "(nothing found)";
  return lines.map((l) => `- ${l.ref} — ${l.label}: ${l.note}`).join("\n");
}
