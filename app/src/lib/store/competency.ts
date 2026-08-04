/**
 * Competency questions (migrations/0027_competency_question.sql,
 * axioms-and-reasoner.md §16.2, §19.6 task 4): a stored SPARQL ASK/SELECT plus an
 * expected shape, run on demand. "Your model answers 41 of 47 questions" is the
 * one number on the Questions tab that answers "is this model finished?".
 *
 * Not part of the `lib/store` barrel (`store/index.ts`) — same reasoning as
 * `lib/reason/store.ts`, which this file's shape mirrors: a dedicated feature
 * store reached by its own routes/tools, not a generic page slice every BFF route
 * shares.
 */
import { randomUUID } from "node:crypto";
import type { Store } from "oxigraph";

import type { Executor } from "../db/pool";
import { getPool } from "../db/pool";
import { loadGraph } from "../sparql/branch";
import { query, queryForm, assertWithinLimits, type QueryResult } from "../sparql/store";
import { MAIN_GRAPH, OWL, RDF, RDFS } from "./triples";
import type {
  CompetencyQuestionRow,
  CqResult,
  NewCompetencyQuestion,
  SavedCompetencyQuestion,
  UpdateCompetencyQuestion,
} from "../schemas/competency";

export class CompetencyQueryError extends Error {
  constructor(
    readonly form: string,
    detail: string,
  ) {
    super(detail);
  }
}

/** ASK or SELECT only — the sibling of `assertMonotonic` (reason/monotonic.ts):
 *  a competency question reads the model, it never writes it or constructs a new
 *  graph, so CONSTRUCT/DESCRIBE/an update string are refused by name. */
export function assertCompetencyQuery(sparql: string): void {
  const form = queryForm(sparql);
  if (form !== "ASK" && form !== "SELECT") {
    throw new CompetencyQueryError(
      form || "(none)",
      `a competency question must be ASK or SELECT, got '${form || "(none)"}'`,
    );
  }
  assertWithinLimits(sparql);
}

interface CompetencyQuestionDbRow {
  id: string;
  question: string;
  sparql: string;
  expect_kind: "ask" | "rows_min";
  expect_value: string;
  enabled: boolean;
  source: string | null;
}

function toRow(r: CompetencyQuestionDbRow): CompetencyQuestionRow {
  return {
    id: r.id,
    question: r.question,
    sparql: r.sparql,
    expectKind: r.expect_kind,
    expectValue: r.expect_value,
    enabled: r.enabled,
    source: r.source,
  };
}

export async function listQuestions(
  x: Executor = getPool(),
): Promise<CompetencyQuestionRow[]> {
  const { rows } = await x.query<CompetencyQuestionDbRow>(
    `SELECT id, question, sparql, expect_kind, expect_value, enabled, source
     FROM competency_question ORDER BY id`,
  );
  return rows.map(toRow);
}

function withVerdict(row: CompetencyQuestionRow, store: Store): SavedCompetencyQuestion {
  const { enforceable, missing } = checkEnforceable(row.sparql, store);
  return { ...row, enforceable, inertReason: missing };
}

/** Every question plus whether it can run at all — the GET list view (§19.6 G2
 *  addition: editable rows need to show enforceability before a run). */
export async function listWithEnforceability(
  x: Executor = getPool(),
): Promise<SavedCompetencyQuestion[]> {
  const [rows, store] = await Promise.all([listQuestions(x), loadGraph(x, MAIN_GRAPH)]);
  return rows.map((row) => withVerdict(row, store));
}

/** One question's save-time verdict (§19.6 G2 addition: create/update responses
 *  carry `enforceable`/`inertReason` so the drawer can toast "saved inert"). */
export async function enforceabilityOf(
  row: CompetencyQuestionRow,
  x: Executor = getPool(),
): Promise<SavedCompetencyQuestion> {
  const store = await loadGraph(x, MAIN_GRAPH);
  return withVerdict(row, store);
}

export async function createQuestion(
  input: NewCompetencyQuestion,
  createdBy: string,
  x: Executor = getPool(),
): Promise<CompetencyQuestionRow> {
  assertCompetencyQuery(input.sparql);
  const id = `cq-${randomUUID()}`;
  const { rows } = await x.query<CompetencyQuestionDbRow>(
    `INSERT INTO competency_question
       (id, question, sparql, expect_kind, expect_value, source, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, question, sparql, expect_kind, expect_value, enabled, source`,
    [
      id,
      input.question,
      input.sparql,
      input.expectKind,
      input.expectValue,
      input.source,
      createdBy,
    ],
  );
  return toRow(rows[0]);
}

export async function updateQuestion(
  id: string,
  patch: UpdateCompetencyQuestion,
  x: Executor = getPool(),
): Promise<CompetencyQuestionRow | null> {
  assertCompetencyQuery(patch.sparql);
  const { rows } = await x.query<CompetencyQuestionDbRow>(
    `UPDATE competency_question
     SET question = $2, sparql = $3, expect_kind = $4, expect_value = $5,
         source = $6, enabled = $7, updated_at = now()
     WHERE id = $1
     RETURNING id, question, sparql, expect_kind, expect_value, enabled, source`,
    [
      id,
      patch.question,
      patch.sparql,
      patch.expectKind,
      patch.expectValue,
      patch.source,
      patch.enabled,
    ],
  );
  return rows[0] ? toRow(rows[0]) : null;
}

export async function deleteQuestion(
  id: string,
  x: Executor = getPool(),
): Promise<boolean> {
  const { rowCount } = await x.query(`DELETE FROM competency_question WHERE id = $1`, [
    id,
  ]);
  return (rowCount ?? 0) > 0;
}

/* -- enforceability: §8.6's three-tier resolution ---------------------------- */

// Namespaces that are SPARQL/RDF/OWL structure, not a term the MODEL has to
// define — `rdf:type`, `owl:sameAs` and friends are always available. A graph
// selector (`urn:weave:graph:*`) is likewise not a vocabulary term. The
// `weave:` ontology namespace (kind classes like `weave:Goal`, properties like
// `weave:describes`) is deliberately NOT here — those ARE model vocabulary a
// question can reference and that can fail to exist, same as `bellbird:` terms.
const STRUCTURAL_PREFIXES = [RDF, RDFS, OWL, "urn:weave:graph:"];

/** Every full `<iri>` a query names, minus SPARQL/RDF structure. Angle-bracket
 *  IRIs only, matching this codebase's authoring convention for rule/shape
 *  bodies (reason/monotonic.ts, shacl/render.ts) — a prefixed name would need
 *  the query's own PROLOGUE to expand, which no seeded question uses. */
export function referencedIris(sparql: string): string[] {
  const found = new Set<string>();
  for (const m of sparql.matchAll(/<([^<>\s]+)>/g)) {
    const iri = m[1];
    if (!STRUCTURAL_PREFIXES.some((p) => iri.startsWith(p))) found.add(iri);
  }
  return [...found];
}

const askIn = (pattern: string): string => `ASK { GRAPH <${MAIN_GRAPH}> { ${pattern} } }`;

/** Which of type / property / entity (in that order, §8.6) the model already
 *  has this IRI as — `null` when it is none of the three, i.e. the model has
 *  no word for it at all. */
function resolveVocabTerm(
  iri: string,
  store: Store,
): "type" | "property" | "entity" | null {
  if (query(askIn(`?s a <${iri}>`), store) === true) return "type";
  if (query(askIn(`?s <${iri}> ?o`), store) === true) return "property";
  if (query(askIn(`{ <${iri}> ?p ?o } UNION { ?s ?p <${iri}> }`), store) === true)
    return "entity";
  return null;
}

/** A question is enforceable when every IRI it names resolves to something the
 *  model actually has. What cannot be enforced is not blocked from saving —
 *  it saves inert (§19.6 G2 addition) — this only reports the verdict. */
export function checkEnforceable(
  sparql: string,
  store: Store,
): { enforceable: boolean; missing: string | null } {
  for (const iri of referencedIris(sparql)) {
    if (resolveVocabTerm(iri, store) === null)
      return { enforceable: false, missing: iri };
  }
  return { enforceable: true, missing: null };
}

/* -- running -------------------------------------------------------------- */

function compare(
  result: QueryResult,
  expectKind: "ask" | "rows_min",
  expectValue: string,
): { passed: boolean; got: string } {
  if (expectKind === "ask") {
    const got = result === true;
    return { passed: got === (expectValue === "true"), got: String(got) };
  }
  const rows = Array.isArray(result) ? result.length : 0;
  return { passed: rows >= parseInt(expectValue, 10), got: `${String(rows)} rows` };
}

/** `loadGraph(x, MAIN_GRAPH)` once, then `query()` per enabled question
 *  (§19.6 task 4). A question naming an IRI the model has no word for never
 *  reaches `query()` — it is reported `inert` instead, which is a different
 *  failure from running and finding nothing. */
export async function runQuestions(
  x: Executor = getPool(),
): Promise<{ passed: number; total: number; results: CqResult[] }> {
  const store = await loadGraph(x, MAIN_GRAPH);
  const questions = (await listQuestions(x)).filter((q) => q.enabled);
  const results: CqResult[] = questions.map((q) => {
    const { enforceable, missing } = checkEnforceable(q.sparql, store);
    if (!enforceable) {
      return {
        id: q.id,
        question: q.question,
        passed: false,
        inert: true,
        expected: q.expectValue,
        got: `cannot run: no type, property or entity named '${missing ?? ""}'`,
      };
    }
    const raw = query(q.sparql, store);
    const { passed, got } = compare(raw, q.expectKind, q.expectValue);
    return {
      id: q.id,
      question: q.question,
      passed,
      inert: false,
      expected: q.expectValue,
      got,
    };
  });
  return {
    passed: results.filter((r) => r.passed).length,
    total: results.length,
    results,
  };
}
