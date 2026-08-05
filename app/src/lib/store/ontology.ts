/**
 * The ontology summary NL→SPARQL grounds against: every kind and connector, with
 * labels, plain-language notes and domain/range — rendered as prompt text, not
 * JSON, because the model reads it, not a parser. One query per shape, pivoted in
 * SQL like every other slice.
 */
import type { Store, Term } from "oxigraph";

import { getPool, type Executor } from "../db/pool";
import { loadGraph } from "../sparql/branch";
import { query } from "../sparql/store";

import { MAIN_GRAPH } from "./triples";

const PIVOT = `
  vals AS (
    SELECT st.lexical AS s, pt.lexical AS p, min(ot.lexical) AS o
    FROM quad q
    JOIN term gt ON gt.id = q.g AND gt.lexical = '${MAIN_GRAPH}'
    JOIN term st ON st.id = q.s
    JOIN term pt ON pt.id = q.p
    JOIN term ot ON ot.id = q.o
    GROUP BY st.lexical, pt.lexical
  ),
  subj AS (SELECT s, jsonb_object_agg(p, o) AS v FROM vals GROUP BY s)`;

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const SKOS = "http://www.w3.org/2004/02/skos/core#";
const W = "https://weave.io/ontology/";

const KINDS_SQL = `
  WITH ${PIVOT}
  SELECT s AS iri, v->>'${RDFS}label' AS label,
         COALESCE(v->>'${SKOS}definition', v->>'${RDFS}comment') AS note
  FROM subj WHERE v ? '${W}kindId' ORDER BY s`;

const CONNECTORS_SQL = `
  WITH ${PIVOT}
  SELECT c.s AS iri, c.v->>'${RDFS}label' AS label, c.v->>'${RDFS}comment' AS note,
         d.v->>'${RDFS}label' AS domain, r.v->>'${RDFS}label' AS range
  FROM subj c
  LEFT JOIN subj d ON d.s = c.v->>'${RDFS}domain'
  LEFT JOIN subj r ON r.s = c.v->>'${RDFS}range'
  WHERE c.v ? '${W}connectorId' ORDER BY c.s`;

// Datatype properties (weave:propertyKind), previously invisible to every prompt
// (§9 of the epic plan): `store/triples.ts`'s `kprop` CTE is the only place this
// vocabulary existed before. `min()` in PIVOT would collapse `weave:option`
// (multi-valued) to one value, so options get their own aggregation CTE.
const PROPERTIES_SQL = `
  WITH ${PIVOT},
  opts AS (
    SELECT st.lexical AS s, string_agg(ot.lexical, ' | ' ORDER BY ot.lexical) AS options
    FROM quad q
    JOIN term gt ON gt.id = q.g AND gt.lexical = '${MAIN_GRAPH}'
    JOIN term pt ON pt.id = q.p AND pt.lexical = '${W}option'
    JOIN term st ON st.id = q.s
    JOIN term ot ON ot.id = q.o
    GROUP BY st.lexical
  )
  SELECT p.s AS iri, p.v->>'${RDFS}label' AS label,
         d.v->>'${RDFS}label' AS domain, o.options
  FROM subj p
  LEFT JOIN subj d ON d.s = p.v->>'${RDFS}domain'
  LEFT JOIN opts o ON o.s = p.s
  WHERE p.v ? '${W}propertyKind' ORDER BY p.s`;

// Every labelled subject with an `rdf:type`, for `ontologySlice`'s hop-1
// entity resolution: "Field" the entity resolves to its kind, same as
// "Field" the kind's own label does.
const ENTITY_KINDS_SQL = `
  WITH ${PIVOT}
  SELECT v->>'${RDFS}label' AS label, v->>'${RDF}type' AS "kindIri"
  FROM subj WHERE v ? '${RDFS}label' AND v ? '${RDF}type'`;

interface SummaryRow {
  iri: string;
  label: string | null;
  note: string | null;
  domain?: string | null;
  range?: string | null;
}

interface PropertyRow {
  iri: string;
  label: string | null;
  domain: string | null;
  options: string | null;
}

interface EntityKindRow {
  label: string | null;
  kindIri: string | null;
}

const line = (row: SummaryRow): string => {
  const head = `- <${row.iri}> "${row.label ?? row.iri}"`;
  const dr =
    row.domain != null || row.range != null
      ? ` [${row.domain ?? "?"} → ${row.range ?? "?"}]`
      : "";
  const note = row.note == null ? "" : ` — ${row.note}`;
  return `${head}${dr}${note}`;
};

const propertyLine = (row: PropertyRow): string => {
  const head = `- <${row.iri}> "${row.label ?? row.iri}"`;
  const on = row.domain == null ? "" : ` on ${row.domain}`;
  const opts = row.options == null ? "" : `: one of ${row.options}`;
  return `${head}${on}${opts}`;
};

interface OntologyRows {
  kinds: SummaryRow[];
  connectors: SummaryRow[];
  properties: PropertyRow[];
}

async function fetchOntologyRows(x: Executor): Promise<OntologyRows> {
  const [kinds, connectors, properties] = await Promise.all([
    x.query<SummaryRow>(KINDS_SQL),
    x.query<SummaryRow>(CONNECTORS_SQL),
    x.query<PropertyRow>(PROPERTIES_SQL),
  ]);
  return { kinds: kinds.rows, connectors: connectors.rows, properties: properties.rows };
}

/** Classes, then connectors, then datatype properties — one block each, shared
 *  by `ontologySummary` (every row) and `ontologySlice` (a filtered subset). */
function renderSummary(rows: OntologyRows): string {
  return [
    "Classes (kinds):",
    ...rows.kinds.map(line),
    "",
    "Connectors (predicates between instances) [domain → range]:",
    ...rows.connectors.map(line),
    "",
    "Datatype properties (literal values on instances) [on kind]:",
    ...rows.properties.map(propertyLine),
  ].join("\n");
}

/** Prompt-ready text: classes, connectors and datatype properties, one line each. */
export async function ontologySummary(x: Executor = getPool()): Promise<string> {
  return renderSummary(await fetchOntologyRows(x));
}

const matchesSeed = (text: string, seeds: readonly string[]): boolean => {
  const lower = text.toLowerCase();
  return seeds.some((seed) => lower.includes(seed.toLowerCase()));
};

/** The summary, cut to kinds, connectors and properties within two hops of the
 *  seeds (labels or IRIs the source text mentions). Empty seeds fall back to
 *  the full summary: a slice of nothing is a bug, not a feature.
 *
 *  Hop 1: kinds whose label or IRI matches a seed, plus entities matching a
 *  seed resolved to their kind. Hop 2: connectors whose domain or range is a
 *  hop-1 kind, and datatype properties whose domain is a hop-1 kind.
 *
 *  ponytail: two fixed hops, no N parameter — the upgrade path is a hops
 *  argument the day a caller needs it. */
export async function ontologySlice(
  seeds: readonly string[],
  x: Executor = getPool(),
): Promise<string> {
  if (seeds.length === 0) return ontologySummary(x);

  const [rows, entityKinds] = await Promise.all([
    fetchOntologyRows(x),
    x.query<EntityKindRow>(ENTITY_KINDS_SQL),
  ]);

  const entityKindIris = new Set(
    entityKinds.rows
      .filter((r) => r.label != null && matchesSeed(r.label, seeds))
      .map((r) => r.kindIri)
      .filter((k): k is string => k != null),
  );

  const hop1 = rows.kinds.filter(
    (k) =>
      matchesSeed(k.label ?? "", seeds) ||
      matchesSeed(k.iri, seeds) ||
      entityKindIris.has(k.iri),
  );
  const hop1Labels = new Set(hop1.map((k) => k.label ?? k.iri));

  const hop2Connectors = rows.connectors.filter(
    (c) =>
      (c.domain != null && hop1Labels.has(c.domain)) ||
      (c.range != null && hop1Labels.has(c.range)),
  );
  const hop2Properties = rows.properties.filter(
    (p) => p.domain != null && hop1Labels.has(p.domain),
  );

  return renderSummary({
    kinds: hop1,
    connectors: hop2Connectors,
    properties: hop2Properties,
  });
}

/**
 * The same three blocks as `ontologySummary`, stripped to label and IRI.
 *
 * NL→SPARQL reads THIS one, not the summary. The prompt now carries graph tools
 * (`search`, `get_entity`, `neighborhood`, `glossary_lookup`, `list_axioms`), and a
 * prompt that also hands over every note and every domain/range teaches the model
 * that it already has everything and the tools are decoration. An index answers the
 * one question a lookup cannot start without — what is this ontology's word for the
 * thing — and leaves every other question to a tool call, where the answer is
 * current rather than a snapshot the route chose.
 *
 * Datatype properties are named here too. They were invisible to every prompt until
 * `PROPERTIES_SQL` landed, and a model that cannot name `bellbird:classification`
 * cannot write a query that filters on it — the index is the one place a name has
 * to appear before a lookup can start.
 *
 * `ontologySummary` is still the right shape for the surfaces that CLASSIFY rather
 * than look up. Extraction has tools now (`search`, `get_entity`, to check whether a
 * candidate entity already exists) and still keeps the summary, because the two
 * answer different questions: the tools say what instances the graph holds, the
 * summary is the fixed vocabulary a candidate must be classified into, and no tool
 * returns it. Claim distillation keeps it for the same reason. So does
 * `ontologySlice`, at a smaller scale, for `axiom.propose`.
 */
export async function ontologyIndex(x: Executor = getPool()): Promise<string> {
  const { kinds, connectors, properties } = await fetchOntologyRows(x);
  const name = (row: { iri: string; label: string | null }): string =>
    `- "${row.label ?? row.iri}" <${row.iri}>`;
  return [
    "Classes (kinds):",
    ...kinds.map(name),
    "",
    "Connectors (predicates between instances):",
    ...connectors.map(name),
    "",
    "Datatype properties (literal values on instances):",
    ...properties.map(name),
  ].join("\n");
}

/** The real weave:/bellbird: IRIs this ontology defines, split by kind vs
 * connector — the same rows ontologySummary renders into the generate
 * prompt, exposed as sets instead of text. The ask route's vocabulary check
 * (src/lib/sparql/vocabulary.ts) diffs a generated query against this
 * instead of a second, invented source of truth. */
export interface OntologyVocabulary {
  classes: Set<string>;
  connectors: Set<string>;
}

export async function ontologyVocabulary(
  x: Executor = getPool(),
): Promise<OntologyVocabulary> {
  const { kinds, connectors } = await fetchOntologyRows(x);
  return {
    classes: new Set(kinds.map((r) => r.iri)),
    connectors: new Set(connectors.map((r) => r.iri)),
  };
}

// ── vocabulary axioms (Phase 3b task 3, axioms-and-reasoner.md §19.6) ──────
//
// OWL axioms from the main graph, rendered as sentences a person can read
// (ui/templates/axioms/vocabularyDerive.ts owns the sentence text). Reads
// through the oxigraph path (loadGraph + query), like shacl/validate.ts —
// NOT the raw-SQL PIVOT above, because these are ordinary triples the
// SPARQL layer already knows how to load and count against.

const OWL = "http://www.w3.org/2002/07/owl#";

const AX_PREFIXES = `PREFIX owl: <${OWL}> PREFIX rdfs: <${RDFS}> PREFIX rdf: <${RDF}>`;

export type VocabAxiomType =
  "inverseOf" | "disjointWith" | "functionalProperty" | "subClassOf" | "equivalentClass";

export interface VocabularyAxiom {
  type: VocabAxiomType;
  sIri: string;
  sLabel: string;
  oIri: string | null;
  oLabel: string | null;
  catches: number;
}

const BINARY_PREDICATE: Readonly<
  Record<Exclude<VocabAxiomType, "functionalProperty">, string>
> = {
  disjointWith: "owl:disjointWith",
  inverseOf: "owl:inverseOf",
  subClassOf: "rdfs:subClassOf",
  equivalentClass: "owl:equivalentClass",
};

function binaryQuery(predicate: string): string {
  return `${AX_PREFIXES} SELECT ?s ?sLabel ?o ?oLabel WHERE {
    GRAPH <${MAIN_GRAPH}> {
      ?s ${predicate} ?o .
      OPTIONAL { ?s rdfs:label ?sLabel }
      OPTIONAL { ?o rdfs:label ?oLabel }
    } }`;
}

const FUNCTIONAL_QUERY = `${AX_PREFIXES} SELECT ?s ?sLabel WHERE {
  GRAPH <${MAIN_GRAPH}> {
    ?s a owl:FunctionalProperty .
    OPTIONAL { ?s rdfs:label ?sLabel }
  } }`;

function localName(iri: string): string {
  const idx = Math.max(iri.lastIndexOf("/"), iri.lastIndexOf("#"));
  return idx === -1 ? iri : iri.slice(idx + 1);
}

function rows(store: Store, sparql: string): Map<string, Term>[] {
  return query(sparql, store) as Map<string, Term>[];
}

// The IRIs interpolated below always come from a row already read out of
// the loaded store, never from a caller — same trust boundary as
// shacl/validate.ts's targetClass/countTargets.
// nosemgrep: no-sparql-interpolation
function countOf(store: Store, pattern: string): number {
  const result = rows(
    store,
    `${AX_PREFIXES} SELECT (COUNT(*) AS ?c) WHERE { GRAPH <${MAIN_GRAPH}> { ${pattern} } }`,
  );
  return Number(result[0]?.get("c")?.value ?? "0");
}

/** Instances of a class, or triples using a property — what a binary axiom
 *  "catches". disjointWith catches instances of BOTH classes. */
function catchesFor(
  store: Store,
  type: VocabAxiomType,
  sIri: string,
  oIri: string | null,
): number {
  if (type === "inverseOf" || type === "functionalProperty") {
    return countOf(store, `?x <${sIri}> ?y`);
  }
  if (type === "disjointWith") {
    return countOf(store, `?x a <${sIri}>`) + countOf(store, `?x a <${oIri ?? ""}>`);
  }
  return countOf(store, `?x a <${sIri}>`); // subClassOf / equivalentClass
}

function binaryAxioms(
  store: Store,
  type: Exclude<VocabAxiomType, "functionalProperty">,
  predicate: string,
): VocabularyAxiom[] {
  return rows(store, binaryQuery(predicate)).map((row) => {
    const sIri = row.get("s")?.value ?? "";
    const oIri = row.get("o")?.value ?? "";
    return {
      type,
      sIri,
      sLabel: row.get("sLabel")?.value ?? localName(sIri),
      oIri,
      oLabel: row.get("oLabel")?.value ?? localName(oIri),
      catches: catchesFor(store, type, sIri, oIri),
    };
  });
}

function functionalAxioms(store: Store): VocabularyAxiom[] {
  return rows(store, FUNCTIONAL_QUERY).map((row) => {
    const sIri = row.get("s")?.value ?? "";
    return {
      type: "functionalProperty" as const,
      sIri,
      sLabel: row.get("sLabel")?.value ?? localName(sIri),
      oIri: null,
      oLabel: null,
      catches: catchesFor(store, "functionalProperty", sIri, null),
    };
  });
}

/** OWL vocabulary axioms on the main graph, one SELECT per axiom type, with
 *  the "catches" count that grounds the sentence's plain-language claim. */
export async function vocabularyAxioms(
  x: Executor = getPool(),
): Promise<VocabularyAxiom[]> {
  const store = await loadGraph(x, MAIN_GRAPH);
  const binaryTypes = Object.entries(BINARY_PREDICATE) as [
    Exclude<VocabAxiomType, "functionalProperty">,
    string,
  ][];
  return [
    ...binaryTypes.flatMap(([type, predicate]) => binaryAxioms(store, type, predicate)),
    ...functionalAxioms(store),
  ];
}

export interface VocabResolution {
  types: string[];
  properties: string[];
  entities: string[];
}

// Everything with an rdfs:label that is NOT itself a marked class or
// connector — the same "real thing the model has" bar §8.6 draws for
// entities (an owl:sameAs/differentFrom/class-assertion axiom names one of
// these, not a type or a property).
const ENTITY_QUERY = `${AX_PREFIXES} PREFIX weave: <${W}> SELECT DISTINCT ?s WHERE {
  GRAPH <${MAIN_GRAPH}> {
    ?s rdfs:label ?l .
    FILTER NOT EXISTS { ?s weave:kindId ?k }
    FILTER NOT EXISTS { ?s weave:connectorId ?c }
  } }`;

/** The type/property/entity IRIs a typed vocabulary term can resolve
 *  against, in §8.6's checking order — the live data behind the Vocabulary
 *  panel's per-keystroke enforceability check. Reuses `ontologyVocabulary`
 *  for types/properties (the same "real vocabulary" source the ask route's
 *  invented-vocabulary check already trusts) and adds entities from the
 *  same loaded store. */
export async function vocabResolution(x: Executor = getPool()): Promise<VocabResolution> {
  const [{ classes, connectors }, store] = await Promise.all([
    ontologyVocabulary(x),
    loadGraph(x, MAIN_GRAPH),
  ]);
  return {
    types: [...classes],
    properties: [...connectors],
    entities: rows(store, ENTITY_QUERY).map((r) => r.get("s")?.value ?? ""),
  };
}

// Pure PREFIX declarations, nothing else: the ask route prepends this verbatim
// to a generated query (SPARQL 1.1 lets the last declaration win, so a
// re-declared prefix is legal), so any non-PREFIX line here would corrupt the
// query it's injected into. The GRAPH-scoping instruction lives in
// nl2sparql.generate.md's Rules list instead.
export const PROMPT_PREFIXES = `PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX rdfs: <${RDFS}>
PREFIX skos: <${SKOS}>
PREFIX weave: <${W}>
PREFIX bellbird: <https://ont.bellbird.coffee/>`;
