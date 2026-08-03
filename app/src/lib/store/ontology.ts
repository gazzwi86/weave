/**
 * The ontology summary NL→SPARQL grounds against: every kind and connector, with
 * labels, plain-language notes and domain/range — rendered as prompt text, not
 * JSON, because the model reads it, not a parser. One query per shape, pivoted in
 * SQL like every other slice.
 */
import { getPool, type Executor } from "../db/pool";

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

interface SummaryRow {
  iri: string;
  label: string | null;
  note: string | null;
  domain?: string | null;
  range?: string | null;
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

async function fetchOntologyRows(
  x: Executor,
): Promise<{ kinds: SummaryRow[]; connectors: SummaryRow[] }> {
  const [kinds, connectors] = await Promise.all([
    x.query<SummaryRow>(KINDS_SQL),
    x.query<SummaryRow>(CONNECTORS_SQL),
  ]);
  return { kinds: kinds.rows, connectors: connectors.rows };
}

/** Prompt-ready text: classes then connectors, one line each. */
export async function ontologySummary(x: Executor = getPool()): Promise<string> {
  const { kinds, connectors } = await fetchOntologyRows(x);
  return [
    "Classes (kinds):",
    ...kinds.map(line),
    "",
    "Connectors (predicates between instances) [domain → range]:",
    ...connectors.map(line),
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
