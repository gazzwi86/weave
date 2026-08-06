/**
 * The thin DB shell for the reasoner (migrations/0026_derivation_run.sql):
 * reads/writes `derivation_run` and `derived_fact`, reads `axiom` and
 * `axiom_exception` (0024), and compiles stored derivation rules off the
 * policy store. Same shape as `lib/insights/`: pure core elsewhere in this
 * module, I/O only here.
 *
 * `oKind` below is oxigraph's own `Term.termType` string ("NamedNode",
 * "BlankNode", "Literal") — chosen because every writer already holds an
 * oxigraph `Quad`/`Term` and no other code in this codebase reads
 * `derived_fact`/`axiom_exception`'s `o_kind` column yet (0024/0026 are
 * unread until this file), so there is no existing convention to match.
 */
import type { Quad, Store, Term } from "oxigraph";

import type { Executor } from "../db/pool";
import { query } from "../sparql/store";
import { getPool } from "../db/pool";

import type { FiredFact } from "./fixpoint";
import { assertMonotonic } from "./monotonic";
import { compileRule, type Rule } from "./rules";

export const DERIVED_GRAPH = "urn:weave:graph:derived";

/** Wire-compatible with `StagedTermSchema` (lib/schemas/proposals.ts:12) for
 *  the iri/literal cases; `bnode` appears only when a rule body matched a
 *  blank node — skolemised graphs should never produce one, but the format
 *  must not lose it if they do. */
export type PremiseTerm =
  | { type: "iri"; value: string }
  | { type: "literal"; value: string; datatype?: string; lang?: string }
  | { type: "bnode"; value: string };

export type Premises = Record<string, PremiseTerm>;

export function termToPremise(t: Term): PremiseTerm {
  if (t.termType === "NamedNode") return { type: "iri", value: t.value };
  if (t.termType === "BlankNode") return { type: "bnode", value: t.value };
  if (t.termType === "Literal") {
    return {
      type: "literal",
      value: t.value,
      datatype:
        t.datatype.value === "http://www.w3.org/2001/XMLSchema#string"
          ? undefined
          : t.datatype.value,
      lang: t.language === "" ? undefined : t.language,
    };
  }
  throw new Error(`cannot record a '${t.termType}' as a derivation premise`);
}

function premisesOf(row: ReadonlyMap<string, Term>): Premises {
  const out: Premises = {};
  for (const [k, v] of row) out[k] = termToPremise(v);
  return out;
}

function objectKind(q: Quad): { oKind: string; oDatatype: string; oLang: string } {
  const o = q.object;
  return {
    oKind: o.termType,
    oDatatype: o.termType === "Literal" ? o.datatype.value : "",
    oLang: o.termType === "Literal" ? o.language : "",
  };
}

/** Conclusion-identity key, matching `axiom_exception`/`derived_fact`'s
 *  primary key exactly (empty-string sentinels for a non-literal object). */
export function factKey(
  axiomIri: string,
  s: string,
  p: string,
  o: string,
  oKind: string,
  oDatatype: string,
  oLang: string,
): string {
  return [axiomIri, s, p, o, oKind, oDatatype, oLang].join("\u0000");
}

export interface AxiomRow {
  iri: string;
  kind: "check" | "derivation" | "vocabulary";
  label: string;
  graph: string;
  enabled: boolean;
  severity: string | null;
  source: string | null;
  quote: string | null;
  // sha256 of the axiom's current body text (T5, council-remediation.md),
  // refreshed by `loadRules` each time it recompiles a derivation axiom.
  // Null for a 'check'/'vocabulary' axiom, or a 'derivation' axiom never
  // (re)loaded since this column shipped.
  bodyHash: string | null;
}

interface AxiomDbRow {
  iri: string;
  kind: string;
  label: string;
  graph: string;
  enabled: boolean;
  severity: string | null;
  source: string | null;
  quote: string | null;
  bodyHash: string | null;
}

export async function listAxioms(
  filter: { kind?: AxiomRow["kind"]; enabled?: boolean },
  x: Executor = getPool(),
): Promise<AxiomRow[]> {
  const clauses: string[] = [];
  const params: (string | boolean)[] = [];
  if (filter.kind !== undefined) {
    params.push(filter.kind);
    clauses.push(`kind = $${String(params.length)}`);
  }
  if (filter.enabled !== undefined) {
    params.push(filter.enabled);
    clauses.push(`enabled = $${String(params.length)}`);
  }
  const where = clauses.length === 0 ? "" : `WHERE ${clauses.join(" AND ")}`;
  const { rows } = await x.query<AxiomDbRow>(
    `SELECT iri, kind, label, graph, enabled, severity, source, quote,
            body_hash AS "bodyHash"
     FROM axiom ${where} ORDER BY iri`,
    params,
  );
  return rows as AxiomRow[];
}

/** One axiom by its full IRI, or `null` — `compile_policy`'s (policy/cedar.ts)
 *  only reader of `axiom`: it needs `kind` (a derivation/vocabulary axiom is
 *  refused, not compiled) and `label` (the compiled policy's header comment),
 *  neither of which `listAxioms` filters by iri. */
export async function getAxiom(
  iri: string,
  x: Executor = getPool(),
): Promise<AxiomRow | null> {
  const { rows } = await x.query<AxiomDbRow>(
    `SELECT iri, kind, label, graph, enabled, severity, source, quote,
            body_hash AS "bodyHash"
     FROM axiom WHERE iri = $1`,
    [iri],
  );
  return rows.length === 0 ? null : (rows[0] as AxiomRow);
}

// GRAPH ?g, unbound, for the same reason parse.ts wraps every one of its
// queries: `loadPolicyStore` materialises every policy document under ONE named
// graph IRI, never the default graph, so a pattern without a GRAPH wrapper
// matches the empty default graph. Without it this query returns nothing, every
// authored derivation axiom is skipped as "no sh:rule/sh:construct body", and
// only the OWL 2 RL builtins ever fire. That shipped, and stayed invisible until
// the seed grew its first derivation axiom.
const RULE_SPARQL = `
  PREFIX sh: <http://www.w3.org/ns/shacl#>
  SELECT ?shape ?construct WHERE {
    GRAPH ?g { ?shape sh:rule ?rule . ?rule sh:construct ?construct }
  }`;

/** `axiom.iri` → its `sh:construct` body text, for every derivation axiom the
 *  policy store carries a `sh:rule`/`sh:construct` pair for — enabled or not.
 *  Shared by `loadRules` (which then compiles and gate-checks the enabled
 *  subset) and the `list_axioms` MCP tool (which just wants the text). */
export async function ruleBodies(x: Executor = getPool()): Promise<Map<string, string>> {
  // Deferred import: `loadPolicyStore` lives in `sparql/branch.ts`, which
  // this module must not import at module scope (it would make every
  // fixpoint-only caller pull in the branch/union machinery it doesn't use).
  const { loadPolicyStore } = await import("../sparql/branch");
  const store = await loadPolicyStore(x);
  return ruleBodiesFrom(store);
}

/** The pure half of `ruleBodies`: the store is already loaded. Split out so the
 *  named-graph requirement above can be tested without a database, which is the
 *  only reason the missing GRAPH wrapper went unnoticed for a whole phase. */
export function ruleBodiesFrom(store: Store): Map<string, string> {
  const bodyRows = query(RULE_SPARQL, store);
  const bodies = new Map<string, string>();
  if (Array.isArray(bodyRows)) {
    for (const row of bodyRows as Map<string, Term>[]) {
      const shape = row.get("shape");
      const construct = row.get("construct");
      if (shape !== undefined && construct !== undefined) {
        bodies.set(shape.value, construct.value);
      }
    }
  }
  return bodies;
}

/** Enabled derivation axioms from the policy graphs, compiled and
 *  gate-checked. A stored rule failing `assertMonotonic` at load is
 *  returned in `skipped` with the error message, never silently dropped —
 *  a rule that could write anything unbounded must never run just because
 *  nobody noticed it stopped compiling. */
export async function loadRules(
  x: Executor = getPool(),
): Promise<{ rules: Rule[]; skipped: { iri: string; reason: string }[] }> {
  const bodies = await ruleBodies(x);
  const axioms = await listAxioms({ kind: "derivation", enabled: true }, x);
  const loaded = loadRulesFrom(axioms, bodies);
  // Refreshes each row's cached hash every time its body is actually read and
  // recompiled (T5). The row mirrors whatever `ruleBodies` last saw and is
  // never a second source of truth for the body, which still lives in the
  // policy graph (THE LAW). It happens here rather than in `loadRulesFrom`,
  // because that half is deliberately pure so the monotonicity gate can be
  // tested without a database.
  for (const rule of loaded.rules) {
    await x.query(`UPDATE axiom SET body_hash = $2 WHERE iri = $1`, [
      rule.iri,
      rule.bodyHash,
    ]);
  }
  return loaded;
}

/** The pure half of `loadRules`: axioms and bodies are already loaded. Split
 *  out so the monotonicity gate can be tested without a database, same
 *  reasoning as `ruleBodiesFrom` above. Runs `assertMonotonic` before
 *  `compileRule` — a rule failing it lands in `skipped` with its message,
 *  never silently dropped, and never compiled/run. */
export function loadRulesFrom(
  axioms: readonly AxiomRow[],
  bodies: ReadonlyMap<string, string>,
): { rules: Rule[]; skipped: { iri: string; reason: string }[] } {
  const rules: Rule[] = [];
  const skipped: { iri: string; reason: string }[] = [];
  for (const axiom of axioms) {
    const sparql = bodies.get(axiom.iri);
    if (sparql === undefined) {
      skipped.push({
        iri: axiom.iri,
        reason: "no sh:rule/sh:construct body in the policy store",
      });
      continue;
    }
    try {
      assertMonotonic(sparql);
      rules.push(compileRule(axiom.iri, axiom.label, sparql));
    } catch (err) {
      skipped.push({
        iri: axiom.iri,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return { rules, skipped };
}

export async function insertRun(
  x: Executor,
  graph: string,
  requestedBy: string,
): Promise<string> {
  const { randomUUID } = await import("node:crypto");
  const id = randomUUID();
  await x.query(
    `INSERT INTO derivation_run (id, graph, status, requested_by) VALUES ($1, $2, 'running', $3)`,
    [id, graph, requestedBy],
  );
  return id;
}

export type DerivationRunStatus = "running" | "done" | "capped" | "degraded" | "failed";

/**
 * Statuses whose `derived_fact` rows are trustworthy enough to read a proof back
 * from (council remediation T8, defect 3). `executeRun` (reason/run.ts) inserts
 * facts and, for a main-graph run, writes them into `urn:weave:graph:derived`
 * for BOTH 'done' and 'degraded' — a degraded run only means some OTHER rule was
 * skipped (failed `assertMonotonic` or missing a body); the facts it DID fire are
 * exactly as trustworthy as a 'done' run's, just possibly incomplete. 'capped'
 * and 'failed' persist nothing at all (`executeRun` returns/throws before
 * `insertFacts`), so they never have rows to find; named here anyway so the
 * intent — not just the current absence of rows — is what the query encodes.
 *
 * DECISION: allow the lookup for a degraded run, rather than stop persisting its
 * facts. The alternative (never write a degraded run's facts) would silently
 * drop real, correctly-derived conclusions just because a different rule on the
 * same run couldn't compile — worse than showing them with a full, honest proof.
 */
export const EXPLAINABLE_RUN_STATUSES: readonly DerivationRunStatus[] = [
  "done",
  "degraded",
];

export async function finishRun(
  x: Executor,
  runId: string,
  status: Exclude<DerivationRunStatus, "running">,
  iterations: number,
  derived: number,
  detail: string | null,
): Promise<void> {
  await x.query(
    `UPDATE derivation_run
     SET status = $2, finished_at = now(), iterations = $3, derived = $4, detail = $5
     WHERE id = $1`,
    [runId, status, iterations, derived, detail],
  );
}

/** Inserts one `derived_fact` row per fired fact, `seq` in fired order.
 *  Returns the number of rows inserted. `bodyHashByAxiom` snapshots each
 *  fact's rule body at the moment it fired (T5) — keyed by the same `Rule.iri`
 *  the fixed-point loop was run with, builtins included, so a later rule
 *  edit cannot silently re-narrate this fact's proof. Defaults to empty for
 *  callers (tests, mainly) that do not care: a fact inserted that way just
 *  carries no snapshot, the same as one inserted before this column existed. */
export async function insertFacts(
  x: Executor,
  runId: string,
  facts: readonly FiredFact[],
  bodyHashByAxiom: ReadonlyMap<string, string> = new Map(),
): Promise<number> {
  let seq = 0;
  for (const f of facts) {
    const { oKind, oDatatype, oLang } = objectKind(f.quad);
    await x.query(
      `INSERT INTO derived_fact
         (run_id, seq, axiom_iri, iteration, s, p, o, o_kind, o_datatype, o_lang, premises, body_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)`,
      [
        runId,
        seq,
        f.axiomIri,
        f.iteration,
        f.quad.subject.value,
        f.quad.predicate.value,
        f.quad.object.value,
        oKind,
        oDatatype,
        oLang,
        JSON.stringify(premisesOf(f.premises)),
        bodyHashByAxiom.get(f.axiomIri) ?? null,
      ],
    );
    seq++;
  }
  return seq;
}

interface ExceptionKeyRow {
  axiom_iri: string;
  s: string;
  p: string;
  o: string;
  o_kind: string;
  o_datatype: string;
  o_lang: string;
}

export async function listExceptions(x: Executor = getPool()): Promise<Set<string>> {
  const { rows } = await x.query<ExceptionKeyRow>(
    `SELECT axiom_iri, s, p, o, o_kind, o_datatype, o_lang FROM axiom_exception`,
  );
  return new Set(
    rows.map((r) =>
      factKey(r.axiom_iri, r.s, r.p, r.o, r.o_kind, r.o_datatype, r.o_lang),
    ),
  );
}

/** Distinct axiom IRIs that derived a fact about `subjectIri` in the most recent
 *  EXPLAINABLE run — the `constraints_for` MCP tool's `derivations` field
 *  (axioms-and-reasoner.md §19.3 task 12). 'done' and 'degraded' both qualify
 *  (see `EXPLAINABLE_RUN_STATUSES`); 'capped'/'failed'/'running' are skipped. */
export async function latestDerivations(
  subjectIri: string,
  x: Executor = getPool(),
): Promise<string[]> {
  const { rows } = await x.query<{ axiomIri: string }>(
    `WITH latest AS (
       SELECT id FROM derivation_run
       WHERE status = ANY($2::text[]) ORDER BY started_at DESC LIMIT 1
     )
     SELECT DISTINCT axiom_iri AS "axiomIri" FROM derived_fact
     WHERE s = $1 AND run_id IN (SELECT id FROM latest)`,
    [subjectIri, EXPLAINABLE_RUN_STATUSES],
  );
  return rows.map((r) => r.axiomIri);
}

export interface DerivationRunRow {
  id: string;
  graph: string;
  status: DerivationRunStatus;
  requestedBy: string;
  startedAt: string;
  finishedAt: string | null;
  iterations: number | null;
  derived: number | null;
  detail: string | null;
}

const RUN_ROW_SQL = `
  SELECT id, graph, status, requested_by AS "requestedBy",
         started_at AS "startedAt", finished_at AS "finishedAt",
         iterations, derived, detail
  FROM derivation_run`;

export async function listRuns(x: Executor = getPool()): Promise<DerivationRunRow[]> {
  const { rows } = await x.query<DerivationRunRow>(
    `${RUN_ROW_SQL} ORDER BY started_at DESC`,
  );
  return rows;
}

export interface DerivedFactRow {
  runId: string;
  seq: number;
  axiomIri: string;
  iteration: number;
  s: string;
  p: string;
  o: string;
  oKind: string;
  oDatatype: string;
  oLang: string;
  premises: Premises;
  status: "pending" | "excluded" | "applied";
  // sha256 of the rule body that fired this fact, snapshotted at derivation
  // time (T5). Null for a row inserted before this column existed, or by a
  // caller that did not pass `insertFacts` a hash for this axiom.
  bodyHash: string | null;
}

/** The most recent EXPLAINABLE run's `derived_fact` row matching a conclusion's
 *  full term identity — `explain_fact`'s proof lookup (§19.7 task 7). 'done' and
 *  'degraded' both qualify (see `EXPLAINABLE_RUN_STATUSES`); 'capped'/'failed'/
 *  'running' are skipped, same reasoning as `latestDerivations`. */
export async function findLatestDerivedFact(
  s: string,
  p: string,
  o: string,
  oKind: string,
  oDatatype: string,
  oLang: string,
  x: Executor = getPool(),
): Promise<DerivedFactRow | null> {
  const { rows } = await x.query<DerivedFactRow>(
    `WITH latest AS (
       SELECT id FROM derivation_run
       WHERE status = ANY($7::text[]) ORDER BY started_at DESC LIMIT 1
     )
     SELECT run_id AS "runId", seq, axiom_iri AS "axiomIri", iteration, s, p, o,
            o_kind AS "oKind", o_datatype AS "oDatatype", o_lang AS "oLang",
            premises, status, body_hash AS "bodyHash"
     FROM derived_fact
     WHERE run_id IN (SELECT id FROM latest)
       AND s = $1 AND p = $2 AND o = $3 AND o_kind = $4
       AND o_datatype = $5 AND o_lang = $6
     LIMIT 1`,
    [s, p, o, oKind, oDatatype, oLang, EXPLAINABLE_RUN_STATUSES],
  );
  return rows.at(0) ?? null;
}

export interface DerivationRunDetail extends DerivationRunRow {
  facts: DerivedFactRow[];
}

const FACT_ROW_SQL = `
  SELECT run_id AS "runId", seq, axiom_iri AS "axiomIri", iteration, s, p, o,
         o_kind AS "oKind", o_datatype AS "oDatatype", o_lang AS "oLang",
         premises, status, body_hash AS "bodyHash"
  FROM derived_fact WHERE run_id = $1 ORDER BY seq`;

/** Excludes the given fact `seq`s from `runId`: records each conclusion's
 *  identity as a permanent `axiom_exception` (so a later run never
 *  re-proposes it, keyed by the conclusion, not the run — warning 4) and
 *  marks the `derived_fact` rows `excluded`. Returns the number marked. */
export async function excludeFacts(
  runId: string,
  seqs: readonly number[],
  actor: string,
  reason?: string,
  x: Executor = getPool(),
): Promise<number> {
  if (seqs.length === 0) return 0;
  await x.query(
    `INSERT INTO axiom_exception
       (axiom_iri, s, p, o, o_kind, o_datatype, o_lang, reason, excluded_by)
     SELECT f.axiom_iri, f.s, f.p, f.o, f.o_kind,
            COALESCE(f.o_datatype, ''), COALESCE(f.o_lang, ''), $3, $4
     FROM derived_fact f
     WHERE f.run_id = $1 AND f.seq = ANY($2::int[])
     ON CONFLICT DO NOTHING`,
    [runId, seqs, reason ?? "excluded from review", actor],
  );
  const { rowCount } = await x.query(
    `UPDATE derived_fact SET status = 'excluded'
     WHERE run_id = $1 AND seq = ANY($2::int[])`,
    [runId, seqs],
  );
  return rowCount ?? 0;
}

export async function getRunWithFacts(
  runId: string,
  x: Executor = getPool(),
): Promise<DerivationRunDetail | null> {
  const { rows } = await x.query<DerivationRunRow>(`${RUN_ROW_SQL} WHERE id = $1`, [
    runId,
  ]);
  const run = rows.at(0);
  if (run === undefined) return null;
  const { rows: facts } = await x.query<DerivedFactRow>(FACT_ROW_SQL, [runId]);
  return { ...run, facts };
}
