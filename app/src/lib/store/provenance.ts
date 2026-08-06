/**
 * PROV-O for real: the relational write path and the GRAPH read path (.SPEC.md §7,
 * council item 8).
 *
 * The `provenance` table stays exactly what the baseline made it — append-only, hash-chained,
 * cheap to insert, indexed by actor and target. Nothing here changes that. What was
 * missing is the other half of §7's sentence: the same facts PROJECTED into
 * `urn:weave:graph:prov` as RDF, so provenance is queryable in SPARQL beside the model
 * it describes rather than only through a bespoke ledger endpoint.
 *
 * THE VOCABULARY IS PROV-O's, not a paraphrase of it:
 *
 *   <activity> a prov:Activity ; prov:startedAtTime … ; prov:wasAssociatedWith <agent> ;
 *              prov:qualifiedAssociation <assoc> ; prov:used … ; prov:generated …
 *   <assoc>    a prov:Association ; prov:agent <agent> ; prov:hadPlan <plan>
 *   <plan>     a prov:Plan ; rdfs:comment "…the prompt the agent followed…"
 *   <agent>    a prov:Agent, prov:SoftwareAgent ; prov:actedOnBehalfOf <human>
 *
 * `prov:hadPlan` hangs off a QUALIFIED ASSOCIATION because that is where PROV-O puts
 * it — the plan qualifies the agent's participation in the activity, not the activity.
 * The association is given a deterministic IRI rather than a blank node so it can be
 * re-projected idempotently.
 *
 * `prov:actedOnBehalfOf` is the AI-acting-for-a-human edge (.SPEC.md §4): staging a
 * change is performed by the software agent and delegated by the person whose proposal
 * it is. Merge has no delegation — a human merges, nothing auto-merges, absolutely.
 *
 * The chain hash is `scripts/seed.mjs`'s, byte for byte (sha256 over the canonical JSON
 * of seq, prev_hash-as-hex, actor, activity, target, payload, created_at). Two writers
 * of one chain that disagreed on the bytes would produce a ledger no verifier can check.
 */
import { createHash } from "node:crypto";

import type { Executor } from "../db/pool";
import { addQuads, type Triple } from "../db/quads";
import type { Term } from "../db/terms";

import { iri, lit, slug, RDF, RDFS, W } from "./triples";

export const PROV_GRAPH = "urn:weave:graph:prov";
export const PROV = "http://www.w3.org/ns/prov#";
const XSD = "http://www.w3.org/2001/XMLSchema#";

/** The ledger payload members the activity feed and PROV-O both read. */
export interface ProvPayload {
  label: string;
  when: string;
  date: string;
  day: number;
  dayFraction: number;
  used: string[];
  generated: string[];
  /** `prov:actedOnBehalfOf` — the person the software agent acted for. */
  onBehalfOf?: string;
  /** `prov:hadPlan` — the prompt or intent the agent followed. */
  plan?: string;
}

/** `prov_agent.type` — PROV-O's two agent subclasses, as the registry stores them. */
export type AgentType = "Person" | "SoftwareAgent";

/** One `provenance` row, as the projection needs it. */
export interface ProvRow {
  externalId: string;
  actorId: string;
  activity: string;
  target: string | null;
  payload: ProvPayload;
  createdAt: string;
  /** `prov_agent.type`, when the actor is a registered agent. */
  agentType: AgentType | null;
}

const agentIri = (name: string): Term => iri(`urn:weave:agent:${slug(name)}`);
const dateTime = (value: string): Term => ({
  kind: "literal",
  value,
  datatype: `${XSD}dateTime`,
});

/**
 * One ledger row as PROV-O triples. Pure: the shape of the record is exactly what a
 * reviewer disputes, so it is testable without a database.
 */
const ABSOLUTE_IRI = /^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|\\^`]+$/;

// `prov:used`/`prov:generated` are `owl:ObjectProperty` with range `prov:Entity` — every
// object under them must be an IRI, never a literal, or the same predicate on the same
// activity carries two term kinds and the exported graph is OWL-inconsistent (council
// finding, 2026-08-06: this used to emit a literal here while `target` below correctly
// emitted an IRI, so the file contradicted itself). `payload.used`/`generated` are
// shared with the activity-feed UI, which wants plain display strings ("Dataset",
// "member: Liam Chapman (owner)") as much as it wants ids, so this cannot demand every
// entry already be an IRI. It applies the SAME split as the `target` guard below: an
// entry that IS an absolute IRI projects as one; an entry that is not is SKIPPED, the
// way a schemeless `target` is skipped rather than replayed broken — never downgraded
// to a literal, because a literal here is the defect, not a fallback for it.
const provEntity = (value: string): Term | null =>
  ABSOLUTE_IRI.test(value) ? iri(value) : null;

export function provTriples(row: ProvRow): Triple[] {
  const s = iri(`urn:weave:activity:${row.externalId}`);
  const assoc = iri(`urn:weave:assoc:${row.externalId}`);
  const agent = agentIri(row.actorId);
  const triples: Triple[] = [
    { s, p: iri(`${RDF}type`), o: iri(`${PROV}Activity`) },
    { s, p: iri(`${RDFS}label`), o: lit(row.payload.label) },
    { s, p: iri(`${W}activityType`), o: lit(row.activity) },
    { s, p: iri(`${PROV}startedAtTime`), o: dateTime(row.createdAt) },
    { s, p: iri(`${PROV}wasAssociatedWith`), o: agent },
    { s, p: iri(`${PROV}qualifiedAssociation`), o: assoc },
    { s: assoc, p: iri(`${RDF}type`), o: iri(`${PROV}Association`) },
    { s: assoc, p: iri(`${PROV}agent`), o: agent },
    { s: agent, p: iri(`${RDF}type`), o: iri(`${PROV}Agent`) },
    { s: agent, p: iri(`${RDFS}label`), o: lit(row.actorId) },
    ...row.payload.used.flatMap((u) => {
      const o = provEntity(u);
      return o === null ? [] : [{ s, p: iri(`${PROV}used`), o }];
    }),
    ...row.payload.generated.flatMap((g) => {
      const o = provEntity(g);
      return o === null ? [] : [{ s, p: iri(`${PROV}generated`), o }];
    }),
  ];
  if (row.agentType !== null) {
    triples.push({ s: agent, p: iri(`${RDF}type`), o: iri(`${PROV}${row.agentType}`) });
  }
  // A bare id here took the whole workspace down once: the term landed in
  // urn:weave:graph:prov and the next bootstrap died on "No scheme found in an
  // absolute IRI" before serving a single graph. Two different jobs follow from
  // that, and putting both in one place was the mistake. THIS function replays
  // history, including rows written before the guard existed, so it skips what it
  // cannot express. `activityRow` refuses the same value at the write path, where
  // stopping it still helps.
  if (row.target !== null && ABSOLUTE_IRI.test(row.target)) {
    triples.push({ s, p: iri(`${PROV}used`), o: iri(row.target) });
  }
  if (row.payload.onBehalfOf !== undefined) {
    // `prov:actedOnBehalfOf` is agent-to-agent and therefore GLOBAL: on its own it says
    // "this agent has at some point acted for that person", and a query joining it to an
    // activity returns the cross product of every delegation the agent ever had (seen,
    // not theorised — the round-trip test printed one staging activity four times). The
    // per-activity fact is `prov:Delegation`, so both are emitted: the plain edge because
    // it is true, the qualified one because it is answerable.
    const superior = agentIri(row.payload.onBehalfOf);
    const delegation = iri(`urn:weave:delegation:${row.externalId}`);
    triples.push(
      // The superior is named by IRI here and may never appear as an ACTOR anywhere —
      // which was masked until 2026-07-26 by merge attributing itself to the author, so
      // a proposal's author always had an activity of their own to be labelled by. Type
      // and label them from the delegation itself: a graph that names an agent it cannot
      // name is not an audit trail.
      { s: superior, p: iri(`${RDF}type`), o: iri(`${PROV}Agent`) },
      { s: superior, p: iri(`${RDFS}label`), o: lit(row.payload.onBehalfOf) },
      { s: agent, p: iri(`${PROV}actedOnBehalfOf`), o: superior },
      { s: agent, p: iri(`${PROV}qualifiedDelegation`), o: delegation },
      { s: delegation, p: iri(`${RDF}type`), o: iri(`${PROV}Delegation`) },
      { s: delegation, p: iri(`${PROV}agent`), o: superior },
      { s: delegation, p: iri(`${PROV}hadActivity`), o: s },
    );
  }
  if (row.payload.plan !== undefined) {
    const plan = iri(`urn:weave:plan:${row.externalId}`);
    triples.push(
      { s: assoc, p: iri(`${PROV}hadPlan`), o: plan },
      { s: plan, p: iri(`${RDF}type`), o: iri(`${PROV}Plan`) },
      { s: plan, p: iri(`${RDFS}comment`), o: lit(row.payload.plan) },
    );
  }
  return triples;
}

/** `seed.mjs`'s canonical JSON: sorted keys, no whitespace. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const obj = value as Record<string, unknown>;
  // Code-point order, which is what `Array.sort()` does by default and therefore what
  // seed.mjs hashed. A locale-aware comparison would reorder keys and break the chain.
  const entries = Object.keys(obj)
    .sort((a, b) => (a < b ? -1 : 1))
    .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`);
  return `{${entries.join(",")}}`;
}

/** The seven chained fields, in the baseline's order. `prevHash` is lowercase hex or null. */
export function chainHash(row: {
  seq: string;
  prevHash: string | null;
  actorId: string;
  activity: string;
  target: string | null;
  payload: ProvPayload;
  createdAt: string;
}): Buffer {
  return createHash("sha256")
    .update(
      canonical([
        Number(row.seq),
        row.prevHash,
        row.actorId,
        row.activity,
        row.target,
        row.payload,
        row.createdAt,
      ]),
    )
    .digest();
}

// The ledger renders `day` as an index on a 7-day axis whose last day is today, so a
// row written now is day 6 — the same day the seeded "Today …" rows carry.
const TODAY_INDEX = 6;

/** Ledger display members derived from the clock, so a new row renders like a seeded one. */
export function nowPayload(
  now: Date,
): Pick<ProvPayload, "when" | "date" | "day" | "dayFraction"> {
  const iso = now.toISOString();
  return {
    when: `Today ${iso.slice(11, 16)}`,
    date: iso.slice(0, 10),
    day: TODAY_INDEX,
    dayFraction: Number(
      ((now.getUTCHours() * 3600 + now.getUTCMinutes() * 60) / 86_400).toFixed(4),
    ),
  };
}

const AGENT_TYPE_SQL = `SELECT type FROM prov_agent WHERE name = $1`;

const TIP_SQL = `SELECT hash FROM provenance ORDER BY seq DESC LIMIT 1`;

const INSERT_SQL = `
  INSERT INTO provenance (seq, prev_hash, hash, actor_id, activity, target, payload,
                          created_at, external_id)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`;

export interface NewActivity {
  actorId: string;
  /** `ActivityTypeSchema` — the ledger's own enum, e.g. 'edit' | 'merge'. */
  activity: string;
  target?: string | null;
  label: string;
  used?: string[];
  generated?: string[];
  onBehalfOf?: string;
  plan?: string;
}

/**
 * The ledger row an activity becomes. Pure, and where every defaulting decision lives —
 * so the wrapper below is straight-line I/O with nothing to get wrong untested.
 */
/** The write-path half of the guard: a target that cannot be written as an IRI is
 *  refused here, before it reaches the ledger. `provTriples` skips rather than
 *  throws, because it also replays rows written before this existed. */
function assertTargetIri(target: string | null | undefined): string | null {
  if (target === undefined || target === null) return null;
  if (!ABSOLUTE_IRI.test(target)) {
    throw new Error(
      `activity target must be an absolute IRI, got "${target}" — ` +
        `mint one (urn:weave:<thing>:<id>) rather than passing a bare id`,
    );
  }
  return target;
}

export function activityRow(
  seq: string,
  input: NewActivity,
  agentType: AgentType | null,
  now: Date,
): ProvRow {
  return {
    externalId: `act-${seq}`,
    actorId: input.actorId,
    activity: input.activity,
    target: assertTargetIri(input.target),
    payload: {
      label: input.label,
      used: input.used ?? [],
      generated: input.generated ?? [],
      ...nowPayload(now),
      ...(input.onBehalfOf === undefined ? {} : { onBehalfOf: input.onBehalfOf }),
      ...(input.plan === undefined ? {} : { plan: input.plan }),
    },
    createdAt: now.toISOString(),
    agentType,
  };
}

/**
 * Appends one activity to the chained ledger AND projects it into
 * `urn:weave:graph:prov`, in the caller's transaction. Both or neither: a ledger row
 * with no graph twin is exactly the divergence item 8 is about.
 */
export async function recordActivity(
  x: Executor,
  input: NewActivity,
  now: Date = new Date(),
): Promise<ProvRow> {
  const seqRow = await x.query<{ seq: string }>(
    `SELECT nextval('provenance_seq_seq')::text AS seq`,
  );
  const seq = seqRow.rows[0].seq;
  const tip = await x.query<{ hash: Buffer }>(TIP_SQL);
  const prev = tip.rows.at(0)?.hash ?? null;
  const kind = await x.query<{ type: AgentType }>(AGENT_TYPE_SQL, [input.actorId]);
  const row = activityRow(seq, input, kind.rows.at(0)?.type ?? null, now);
  const prevHash = prev?.toString("hex") ?? null;
  await x.query(INSERT_SQL, [
    seq,
    prev,
    chainHash({ ...row, seq, prevHash }),
    row.actorId,
    row.activity,
    row.target,
    row.payload,
    row.createdAt,
    row.externalId,
  ]);
  await addQuads(x, PROV_GRAPH, provTriples(row));
  return row;
}

const ALL_ROWS_SQL = `
  SELECT p.external_id, p.actor_id, p.activity, p.target, p.payload,
         to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
         a.type AS agent_type
  FROM provenance p
  LEFT JOIN prov_agent a ON a.name = p.actor_id
  WHERE p.external_id IS NOT NULL`;

interface LedgerRow {
  external_id: string;
  actor_id: string;
  activity: string;
  target: string | null;
  payload: ProvPayload;
  created_at: string;
  agent_type: AgentType | null;
}

/**
 * Backfills `urn:weave:graph:prov` from the whole ledger. Idempotent — `addQuads` is
 * `ON CONFLICT DO NOTHING` and logs nothing for a quad that is already there, so a
 * re-run costs a scan and writes no change_log rows.
 */
export async function projectProvenance(x: Executor): Promise<number> {
  const { rows } = await x.query<LedgerRow>(ALL_ROWS_SQL);
  const triples = rows.flatMap((r) =>
    provTriples({
      externalId: r.external_id,
      actorId: r.actor_id,
      activity: r.activity,
      target: r.target,
      payload: r.payload,
      createdAt: r.created_at,
      agentType: r.agent_type,
    }),
  );
  return addQuads(x, PROV_GRAPH, triples);
}
