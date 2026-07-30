/**
 * Mechanical drift checks — no LLM. Three checks, verified against the live seed
 * (.notes-drift.md has the exact counts): stale/missing `weave:updated`, glossary
 * terms nobody describes or references, and nodes with no `rdfs:comment`.
 */
import { getPool, type Executor } from "../db/pool";

import { B, MAIN_GRAPH, RDFS, SKOS, W } from "../store/triples";

export interface MechanicalFinding {
  kind: "stale" | "orphaned-term" | "no-description";
  subjectIri: string;
  detail: string;
  sentence: string;
}

const GLOSSARY_SCHEME = `${B}BusinessGlossaryScheme`;

/**
 * Best-effort parser for the small closed set of relative-date shapes the seed
 * actually uses (verified: "Xh ago", "Xd ago", "Yesterday", "Today", "Mon DD").
 * Returns days-ago, or null when the string does not match any of them.
 *
 * ponytail: the seed stores `weave:updated` as a human-relative display string,
 * not an ISO timestamp — there is no real date to parse. Ceiling: this handles
 * exactly the shapes seen in seed/data/graph.json today; an unrecognised shape
 * is NOT treated as fresh (see checkStale). Upgrade path: switch the seed to a
 * real ISO `weave:updated` and drop this parser entirely.
 */
export function daysAgo(text: string, now: Date = new Date()): number | null {
  const t = text.trim();
  if (/^today$/i.test(t)) return 0;
  if (/^yesterday$/i.test(t)) return 1;
  const hours = /^(\d+)h ago$/i.exec(t);
  if (hours) return Number(hours[1]) / 24;
  const days = /^(\d+)d ago$/i.exec(t);
  if (days) return Number(days[1]);
  const short = /^([A-Za-z]{3}) (\d{1,2})$/.exec(t);
  if (short) {
    const parsed = new Date(`${short[1]} ${short[2]}, ${String(now.getFullYear())}`);
    if (Number.isNaN(parsed.getTime())) return null;
    if (parsed.getTime() > now.getTime()) parsed.setFullYear(parsed.getFullYear() - 1);
    return (now.getTime() - parsed.getTime()) / 86_400_000;
  }
  return null;
}

const NODES_SQL = `
  WITH ids AS (
    SELECT qd.s FROM quad qd
    JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
    JOIN term pt ON pt.id = qd.p AND pt.lexical = $2
  ),
  props AS (
    SELECT st.lexical AS s, pt.lexical AS p, ot.lexical AS o
    FROM quad qd
    JOIN term st ON st.id = qd.s
    JOIN term pt ON pt.id = qd.p
    JOIN term ot ON ot.id = qd.o
    WHERE qd.s IN (SELECT s FROM ids)
  )
  SELECT s AS iri, jsonb_object_agg(p, o) AS v FROM props GROUP BY s`;

interface NodeRow {
  iri: string;
  // jsonb_object_agg only has the predicates a node actually carries — any key
  // can legitimately be missing, which is exactly what these checks look for.
  v: Partial<Record<string, string>>;
}

/** Stale/missing `weave:updated`, older than `maxDays` (default 90). */
export async function checkStale(
  maxDays = 90,
  x: Executor = getPool(),
): Promise<MechanicalFinding[]> {
  const { rows } = await x.query<NodeRow>(NODES_SQL, [MAIN_GRAPH, `${W}nodeId`]);
  const findings: MechanicalFinding[] = [];
  for (const row of rows) {
    const label = row.v[`${RDFS}label`] ?? row.v[`${W}nodeId`] ?? row.iri;
    const updated = row.v[`${W}updated`];
    if (updated === undefined) {
      findings.push({
        kind: "stale",
        subjectIri: row.iri,
        detail: `${label} carries no weave:updated value`,
        sentence: `${label} has no recorded update date.`,
      });
      continue;
    }
    const age = daysAgo(updated);
    if (age === null) {
      findings.push({
        kind: "stale",
        subjectIri: row.iri,
        detail: `${label}'s weave:updated ("${updated}") is not a date this check can compare`,
        sentence: `${label}'s last-updated reads "${updated}" — not a date this check can compare.`,
      });
    } else if (age > maxDays) {
      findings.push({
        kind: "stale",
        subjectIri: row.iri,
        detail: `${label} has not been updated in over ${String(maxDays)} days (last: ${updated})`,
        sentence: `${label} has not been updated in over ${String(maxDays)} days.`,
      });
    }
  }
  return findings;
}

/** Nodes carrying no `rdfs:comment` (description). */
export async function checkNoDescription(
  x: Executor = getPool(),
): Promise<MechanicalFinding[]> {
  const { rows } = await x.query<NodeRow>(NODES_SQL, [MAIN_GRAPH, `${W}nodeId`]);
  return rows
    .filter((row) => row.v[`${RDFS}comment`] === undefined)
    .map((row) => {
      const label = row.v[`${RDFS}label`] ?? row.v[`${W}nodeId`] ?? row.iri;
      return {
        kind: "no-description" as const,
        subjectIri: row.iri,
        detail: `${label} has no description`,
        sentence: `${label} has no description.`,
      };
    });
}

// Terms in the business glossary scheme only — the meta-model's own kind/stratum
// concepts are also skos:Concept but live in MetaModelScheme and never carry
// weave:describes, so including them here would flood this check with false
// orphans (verified against the live seed: 22 glossary terms, 1 real orphan).
const ORPHAN_SQL = `
  WITH terms AS (
    SELECT st.lexical AS s FROM quad qd
    JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
    JOIN term pt ON pt.id = qd.p AND pt.lexical = $2
    JOIN term ot ON ot.id = qd.o AND ot.lexical = $3
    JOIN term st ON st.id = qd.s
  ),
  described AS (
    SELECT DISTINCT st.lexical AS s FROM quad qd
    JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
    JOIN term pt ON pt.id = qd.p AND pt.lexical = $4
    JOIN term st ON st.id = qd.s
  ),
  referenced AS (
    SELECT DISTINCT ot.lexical AS s FROM quad qd
    JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
    JOIN term pt ON pt.id = qd.p AND pt.lexical = ANY($5)
    JOIN term ot ON ot.id = qd.o
  ),
  labels AS (
    SELECT st.lexical AS s, ot.lexical AS label FROM quad qd
    JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
    JOIN term pt ON pt.id = qd.p AND pt.lexical = $6
    JOIN term st ON st.id = qd.s
    JOIN term ot ON ot.id = qd.o
  )
  SELECT t.s AS iri, l.label FROM terms t
  LEFT JOIN labels l ON l.s = t.s
  WHERE t.s NOT IN (SELECT s FROM described) AND t.s NOT IN (SELECT s FROM referenced)`;

/** Glossary terms with no `weave:describes` edge and no incoming skos reference. */
export async function checkOrphanedTerms(
  x: Executor = getPool(),
): Promise<MechanicalFinding[]> {
  const { rows } = await x.query<{ iri: string; label: string | null }>(ORPHAN_SQL, [
    MAIN_GRAPH,
    `${SKOS}inScheme`,
    GLOSSARY_SCHEME,
    `${W}describes`,
    [`${SKOS}broader`, `${SKOS}narrower`, `${SKOS}related`],
    `${SKOS}prefLabel`,
  ]);
  return rows.map((row) => {
    const label = row.label ?? row.iri;
    return {
      kind: "orphaned-term" as const,
      subjectIri: row.iri,
      detail: `${label} describes nothing and is not referenced by any other term`,
      sentence: `${label} is a glossary term nothing in the model points to.`,
    };
  });
}
