/**
 * Operation policy: the five `weave:*` predicates a `weave:Task` carries so an
 * agent can answer "may I run this unsupervised, who do I escalate to, and in
 * what window" (plan §19.4, Phase 2b). Cross-workspace vocabulary, so it is
 * minted under `weave:` rather than the customer's `bellbird:` namespace the
 * per-kind custom-property mechanism (`triples.ts`'s `vals` CTE) uses — that
 * pivot only surfaces bellbird-prefixed predicates, and widening it for five
 * predicates one matrix needs would touch every entity read (plan §19.4).
 *
 * Reads by full `weave:` IRI through the dedicated CTE below, copied from the
 * `glossary.ts` raw quad/term join style rather than the shared `GRAPH_PIVOT`
 * jsonb pivot, because the pivot here is a `MAX(CASE …)` over five predicates
 * on one class of subject, not a whole-graph subject fan-out.
 */
import { getPool, type Executor } from "../db/pool";
import { MAIN_GRAPH, RDF, RDFS, W } from "./triples";

export const OP_PREDICATES = {
  agentExecutable: `${W}agentExecutable`,
  humanOnly: `${W}humanOnly`,
  humanOnlyReason: `${W}humanOnlyReason`,
  escalatesTo: `${W}escalatesTo`,
  escalationWindow: `${W}escalationWindow`,
} as const;

export interface OperationPolicyRow {
  iri: string;
  label: string;
  agentExecutable: boolean | null;
  humanOnly: boolean | null;
  reason: string | null;
  escalatesTo: string | null;
  escalatesToLabel: string | null;
  escalationWindow: string | null;
}

interface PolicyQueryRow {
  iri: string;
  label: string | null;
  agent_executable: boolean | null;
  human_only: boolean | null;
  reason: string | null;
  escalates_to: string | null;
  escalates_to_label: string | null;
  escalation_window: string | null;
}

const toRow = (r: PolicyQueryRow): OperationPolicyRow => ({
  iri: r.iri,
  label: r.label ?? "",
  agentExecutable: r.agent_executable,
  humanOnly: r.human_only,
  reason: r.reason,
  escalatesTo: r.escalates_to,
  escalatesToLabel: r.escalates_to_label,
  escalationWindow: r.escalation_window,
});

// Every main-graph node typed weave:Task, left-joined to a MAX(CASE …) pivot
// over the five OP_PREDICATES and to the escalation target's own label. Null
// means unset; this never invents a default (plan §19.4).
const POLICY_SQL = `
  WITH task AS (
    SELECT qd.s AS s, st.lexical AS iri
    FROM quad qd
    JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
    JOIN term pt ON pt.id = qd.p AND pt.lexical = '${RDF}type'
    JOIN term ot ON ot.id = qd.o AND ot.lexical = '${W}Task'
    JOIN term st ON st.id = qd.s
  ),
  label AS (
    SELECT qd.s AS s, ot.lexical AS label
    FROM quad qd
    JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
    JOIN term pt ON pt.id = qd.p AND pt.lexical = '${RDFS}label'
    JOIN term ot ON ot.id = qd.o
    WHERE qd.s IN (SELECT s FROM task)
  ),
  policy AS (
    SELECT qd.s AS s, pt.lexical AS p, ot.lexical AS o
    FROM quad qd
    JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
    JOIN term pt ON pt.id = qd.p
    JOIN term ot ON ot.id = qd.o
    WHERE qd.s IN (SELECT s FROM task)
      AND pt.lexical = ANY(ARRAY[
        '${OP_PREDICATES.agentExecutable}',
        '${OP_PREDICATES.humanOnly}',
        '${OP_PREDICATES.humanOnlyReason}',
        '${OP_PREDICATES.escalatesTo}',
        '${OP_PREDICATES.escalationWindow}'
      ])
  ),
  pivot AS (
    SELECT s,
      MAX(CASE WHEN p = '${OP_PREDICATES.agentExecutable}' THEN o END)::boolean
        AS agent_executable,
      MAX(CASE WHEN p = '${OP_PREDICATES.humanOnly}' THEN o END)::boolean
        AS human_only,
      MAX(CASE WHEN p = '${OP_PREDICATES.humanOnlyReason}' THEN o END) AS reason,
      MAX(CASE WHEN p = '${OP_PREDICATES.escalatesTo}' THEN o END) AS escalates_to,
      MAX(CASE WHEN p = '${OP_PREDICATES.escalationWindow}' THEN o END)
        AS escalation_window
    FROM policy GROUP BY s
  ),
  esc_label AS (
    SELECT piv.s AS s, ot.lexical AS label
    FROM pivot piv
    JOIN term esc ON esc.kind = 0 AND esc.lexical = piv.escalates_to
    JOIN quad qd ON qd.s = esc.id
    JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
    JOIN term pt ON pt.id = qd.p AND pt.lexical = '${RDFS}label'
    JOIN term ot ON ot.id = qd.o
  )
  SELECT task.iri AS iri, label.label AS label,
    pivot.agent_executable, pivot.human_only, pivot.reason,
    pivot.escalates_to, esc_label.label AS escalates_to_label,
    pivot.escalation_window
  FROM task
  LEFT JOIN label ON label.s = task.s
  LEFT JOIN pivot ON pivot.s = task.s
  LEFT JOIN esc_label ON esc_label.s = task.s`;

/** Every seeded `weave:Task`, with policy values or nulls where unset. */
export async function operationPolicies(
  x: Executor = getPool(),
): Promise<OperationPolicyRow[]> {
  const { rows } = await x.query<PolicyQueryRow>(POLICY_SQL, [MAIN_GRAPH]);
  return rows.map(toRow);
}

/** One task's policy by IRI, or `null` when the IRI names no `weave:Task`. */
export async function operationPolicy(
  iri: string,
  x: Executor = getPool(),
): Promise<OperationPolicyRow | null> {
  const rows = await operationPolicies(x);
  return rows.find((r) => r.iri === iri) ?? null;
}
