/**
 * Versions & changes slice. A proposal is a branch (its named graph) plus the
 * discriminated `proposal_change` rows §7 keeps them in; the display shape of a
 * change rides in that table's `payload`, which is why this reads jsonb members
 * rather than columns.
 *
 * STAGING WRITES QUADS. A `proposal_change` row is the reviewable description of a
 * change; the change itself is the DELTA in the proposal's named graph (§7, and
 * council item 7 — the row without the quads is a branch indistinguishable from a
 * graph that does not exist). `addProposalChange` writes both in one transaction,
 * plus its PROV-O activity, for the same reason `db/quads.ts` fuses the quad and its
 * change_log row: two writes that must not be separable belong in one transaction, not
 * in caller discipline.
 *
 * AND IT RECORDS THE DELTA ON THE ROW (2026-07-31, `payload.triples`). The branch graph
 * is a bag of quads with nothing saying which change wrote which quad, and merge now
 * replays ONLY the accepted changes — so the attribution has to exist somewhere. It
 * lives on the row, in the same wire shape the P5 grammar already used for a
 * caller-stated delta. See `deriveDelta`.
 *
 * WHAT A CHANGE BECOMES, and why it is inferred rather than supplied. The request body
 * is `{entity, kind, tag, note}` — four display strings, fixed by `public/openapi.json`,
 * which is a contract and is not being changed here. So the triples are DERIVED:
 *   * subject — the entity whose `rdfs:label` matches, else a minted
 *     `bellbird:{kind}/{entity}` IRI, so an ADD of something new gets a stable IRI;
 *   * ADD  → `rdf:type` (the class main defines for that kind), `rdfs:label`, and the
 *     note as `rdfs:comment`;
 *   * MOD  → the note as `rdfs:comment` on the resolved subject;
 *   * DEL  → every main quad about the subject, copied into the branch's TOMBSTONE
 *     graph (`sparql/branch.ts`), because a retraction is not expressible as a quad —
 *     and a label matching nothing in main mints an IRI that owns no quads, so the
 *     retraction stages nothing rather than inventing something to retract;
 *   * PAGE → no quads at all; a wiki edit is not a triple.
 * ponytail: an unknown kind stages label + comment without an `rdf:type` rather than
 * failing the request, because rejecting it would be a new 4xx the frozen contract does
 * not document. Upgrade path when the body can carry real terms: take s/p/o directly.
 */
import { randomUUID } from "node:crypto";

import { getPool, withTransaction, type Executor } from "../db/pool";
import { addQuads, matchQuads, type Triple } from "../db/quads";
import { internTerm } from "../db/terms";
import type { Term } from "../db/terms";
import type {
  NewChange,
  Proposal,
  ProposalChange,
  ProposalsResponse,
  StagedTriple,
} from "../schemas/proposals";
import { delGraph } from "../sparql/branch";
import { projectWrite } from "../sparql/sync";

import { versionDiffs } from "./history";
import { createNotification, type NewNotification } from "./notifications";
import { recordActivity } from "./provenance";
import {
  iri,
  lit,
  slug,
  toStagedTriple,
  toTriple,
  B,
  MAIN_GRAPH,
  RDF,
  RDFS,
  W,
} from "./triples";

// quote/confidence/status are P5-additive: jsonb_strip_nulls drops them when a
// manual change never set them, so ProposalChangeSchema's frozen fields are the
// whole object for every change that predates Ingest. `triples` is dropped the same
// way when the change stages no quads at all (a PAGE edit, a pre-scored rejection).
const CHANGES = `(
  SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'entity', c.payload->>'entity', 'kind', c.payload->>'kind',
           'tag', c.payload->>'tag', 'note', c.payload->>'note',
           'quote', c.payload->>'quote',
           'confidence', (c.payload->>'confidence')::float8,
           'status', c.status,
           -- The REASON a change was rejected. Written by stage() and by
           -- setChangeStatus(), and until 2026-08-07 never read back, so a
           -- reviewer opening an ingest proposal saw rows marked rejected and no
           -- explanation for any of them, on the surface whose whole job is to
           -- tell a human why. jsonb_strip_nulls drops it when unset, like the
           -- other additive fields above.
           'reviewNote', c.review_note,
           'triples', c.payload->'triples'
         )) ORDER BY c.seq)
  FROM proposal_change c WHERE c.proposal_id = p.id)`;

const CONFLICTS = `(
  SELECT jsonb_agg(jsonb_build_object(
           'question', k.question,
           'options', (SELECT jsonb_agg(jsonb_build_object('label', o.label, 'source', o.source)
                                        ORDER BY o.ix)
                       FROM proposal_conflict_option o WHERE o.conflict_id = k.id),
           'pick', (SELECT o.ix FROM proposal_conflict_option o
                    WHERE o.conflict_id = k.id AND o.is_picked)
         ) ORDER BY k.seq)
  FROM proposal_conflict k WHERE k.proposal_id = p.id)`;

// `mergedOn` is absent (not null) on an unmerged proposal, so it is stripped; `pick`
// IS nullable in the contract, so the conflicts above are built outside the strip.
const PROPOSAL = `jsonb_strip_nulls(jsonb_build_object(
    'id', p.id, 'name', p.title, 'status', p.status, 'owner', p.author_id,
    'opened', p.opened_label, 'mergedOn', p.merged_label, 'intent', p.intent,
    'approvals', p.reported_approvals,
    'publishedInVersionId', p.published_in_version_id
  )) || jsonb_build_object(
    'changes', COALESCE(${CHANGES}, '[]'::jsonb),
    'conflicts', COALESCE(${CONFLICTS}, '[]'::jsonb)
  )`;

const PROPOSALS_SQL = `
  SELECT jsonb_build_object(
    'currentVersion', (SELECT id FROM model_version WHERE is_current),
    'versions', COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                   'id', id, 'publishedAt', published_at_label,
                   'by', published_by, 'current', is_current,
                   'releaseNote', release_note)) ORDER BY id DESC)
                 FROM model_version), '[]'::jsonb),
    'proposals', COALESCE((SELECT jsonb_agg(${PROPOSAL} ORDER BY p.created_at DESC, p.id)
                 FROM proposal p), '[]'::jsonb)
  ) AS slice`;

/**
 * `tripleDiffs` is DERIVED, in a second query, from the `change_log` rows between two
 * versions' watermarks (`store/history.ts`, migrations/0031). It used to be a join
 * against `version_diff`/`version_diff_line`, which held authored lines for the seeded
 * versions and moved for nothing anyone did — those tables are dropped.
 */
export async function proposalsSlice(
  x: Executor = getPool(),
): Promise<ProposalsResponse> {
  const { rows } = await x.query<{ slice: Omit<ProposalsResponse, "tripleDiffs"> }>(
    PROPOSALS_SQL,
  );
  const slice = rows[0].slice;
  return { ...slice, tripleDiffs: await versionDiffs(x, MAIN_GRAPH, slice.versions) };
}

const PROPOSAL_SQL = `SELECT ${PROPOSAL} AS proposal FROM proposal p WHERE p.id = $1`;

/** `null` when there is no such proposal — the route turns that into a 404. */
export async function findProposal(
  id: string,
  x: Executor = getPool(),
): Promise<Proposal | null> {
  const { rows } = await x.query<{ proposal: Proposal }>(PROPOSAL_SQL, [id]);
  return rows[0]?.proposal ?? null;
}

/**
 * "Start a change proposal" — mints the branch graph term and the `proposal` row, same
 * shape as `openIngestProposal` (store/ingest.ts), the only other caller that mints one.
 * The id is server-generated (`randomUUID`, never caller-supplied). `store/merge.ts`
 * calls this too, to mint the follow-up proposal a merge carries its non-accepted
 * changes to.
 *
 * Given an `x` this runs in the caller's transaction; without one it opens its own —
 * the term intern and the proposal insert are two statements that must land together.
 */
async function insertProposal(
  x: Executor,
  name: string,
  intent: string,
  author: string,
): Promise<Proposal> {
  const id = randomUUID();
  const branch = `urn:weave:branch:${id}`;
  const graphId = await internTerm(x, iri(branch));
  await x.query(
    `INSERT INTO proposal (id, graph_id, title, status, author_id, intent, opened_label)
     VALUES ($1, $2, $3, 'open', $4, $5, 'Just now')`,
    [id, graphId, name, author, intent === "" ? "No intent recorded yet." : intent],
  );
  const created = await findProposal(id, x);
  if (created === null) throw new Error("just-inserted proposal not found");
  return created;
}

export async function createProposal(
  name: string,
  intent: string,
  author: string,
  x?: Executor,
): Promise<Proposal> {
  if (x !== undefined) return insertProposal(x, name, intent, author);
  return withTransaction((tx) => insertProposal(tx, name, intent, author));
}

/** The one auto-attach proposal every drafted change lands on without the caller
 * naming one — mirrors the client's `openDraftProposal` (useCanvasDrafts.ts),
 * server-side, for callers that stage without a user-chosen proposal (type
 * create/edit/delete, .SPEC.md §4/decision 7B). Same name, so a type staged here
 * and an entity drafted on the canvas land in the one review queue. */
export const AUTO_ATTACH_PROPOSAL_NAME = "Canvas drafts";
const AUTO_ATTACH_PROPOSAL_INTENT =
  "Entities and relationships drafted on the canvas, staged for review.";

const FIND_OPEN_BY_NAME_SQL = `
  SELECT id FROM proposal WHERE title = $1 AND status <> 'merged'
  ORDER BY created_at DESC LIMIT 1`;

export async function autoAttachProposal(
  author: string,
  x: Executor = getPool(),
): Promise<Proposal> {
  const found = await x.query<{ id: string }>(FIND_OPEN_BY_NAME_SQL, [
    AUTO_ATTACH_PROPOSAL_NAME,
  ]);
  const id = found.rows.at(0)?.id;
  const existing = id === undefined ? null : await findProposal(id, x);
  if (existing !== null) return existing;
  return createProposal(
    AUTO_ATTACH_PROPOSAL_NAME,
    AUTO_ATTACH_PROPOSAL_INTENT,
    author,
    x,
  );
}

/** One `proposal_change` row as `ProposalChangeSchema` — the shape both writers return. */
const CHANGE_JSON = `jsonb_strip_nulls(jsonb_build_object(
    'entity', payload->>'entity', 'kind', payload->>'kind',
    'tag', payload->>'tag', 'note', payload->>'note',
    'quote', payload->>'quote', 'confidence', (payload->>'confidence')::float8,
    'status', status, 'triples', payload->'triples'))`;

// seq is (proposal_id, seq) UNIQUE, so the next one comes off the rows themselves —
// a stored counter would be a second source of truth for "how many changes" (§4).
//
// $7 status / $8 reviewNote / $9 quote / $10 confidence are P5-additive: every
// existing caller passes them as null, COALESCE(status, 'pending') matches the
// column default, and the extra payload members are omitted (not merged as JSON
// null) so a manual change's payload is byte-identical to before.
//
// $6 `triples` is now THE DELTA THIS ROW STAGES, derived or stated (2026-07-31) —
// merge replays it, so a change that stages quads must record them here or they
// cannot be attributed to it. NULL when the change stages nothing.
const ADD_CHANGE_SQL = `
  INSERT INTO proposal_change (proposal_id, seq, actor_id, kind, payload, status, review_note)
  SELECT p.id,
         COALESCE((SELECT max(c.seq) + 1 FROM proposal_change c WHERE c.proposal_id = p.id), 0),
         p.author_id,
         CASE $2::text WHEN 'DEL' THEN 'QUAD_DEL' WHEN 'PAGE' THEN 'PAGE_UPSERT' ELSE 'QUAD_ADD' END,
         jsonb_build_object('entity', $3::text, 'kind', $4::text, 'tag', $2::text, 'note', $5::text)
           || CASE WHEN $6::jsonb IS NULL THEN '{}'::jsonb
                   ELSE jsonb_build_object('triples', $6::jsonb) END
           || CASE WHEN $9::text IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('quote', $9::text) END
           || CASE WHEN $10::float8 IS NULL THEN '{}'::jsonb
                   ELSE jsonb_build_object('confidence', $10::float8) END,
         COALESCE($7::text, 'pending'),
         $8::text
  FROM proposal p WHERE p.id = $1
  RETURNING ${CHANGE_JSON} AS change`;

/** The software agent staging on a person's behalf — `prov:actedOnBehalfOf`. */
const STAGING_AGENT = "Weave agent";

const LOOKUP_SQL = (predicate: string, match: string): string => `
  SELECT st.lexical AS iri
  FROM quad q
  JOIN term gt ON gt.id = q.g AND gt.lexical = '${MAIN_GRAPH}'
  JOIN term pt ON pt.id = q.p AND pt.lexical = '${predicate}'
  JOIN term ot ON ot.id = q.o AND ${match}
  JOIN term st ON st.id = q.s
  LIMIT 1`;

// Labels are matched case-insensitively; a kindId is an identifier and is not.
const SUBJECT_SQL = LOOKUP_SQL(`${RDFS}label`, "lower(ot.lexical) = lower($1)");
const KIND_CLASS_SQL = LOOKUP_SQL(`${W}kindId`, "ot.lexical = $1");

const BRANCH_SQL = `
  SELECT t.lexical AS branch, p.author_id, p.intent
  FROM proposal p JOIN term t ON t.id = p.graph_id
  WHERE p.id = $1`;

interface BranchRow {
  branch: string;
  author_id: string;
  intent: string;
}

/** The delta a staged change asserts. Pure — the derivation is the disputable part. */
export function changeTriples(
  change: NewChange,
  subject: Term,
  cls: string | null,
): Triple[] {
  if (change.tag === "DEL" || change.tag === "PAGE") return [];
  const comment = { s: subject, p: iri(`${RDFS}comment`), o: lit(change.note) };
  if (change.tag === "MOD") return [comment];
  const label = { s: subject, p: iri(`${RDFS}label`), o: lit(change.entity) };
  const typed = cls === null ? [] : [{ s: subject, p: iri(`${RDF}type`), o: iri(cls) }];
  return [...typed, label, comment];
}

async function lookup(x: Executor, sql: string, value: string): Promise<string | null> {
  const { rows } = await x.query<{ iri: string }>(sql, [value]);
  return rows[0]?.iri ?? null;
}

/** The existing entity of that label, or the IRI a new one gets. */
async function resolveSubject(x: Executor, change: NewChange): Promise<Term> {
  const found = await lookup(x, SUBJECT_SQL, change.entity);
  return iri(found ?? `${B}${slug(change.kind)}/${slug(change.entity)}`);
}

/**
 * THE DELTA A CHANGE STAGES, in the wire form the payload records — the P5 grammar's
 * verbatim triples when the caller stated them, the derived label/type/comment (or the
 * main quads a DEL retracts) when it did not. Recording it is what lets MERGE replay one
 * change and not another: the branch graph is a bag of quads with no column saying which
 * `proposal_change` row put them there, and merge now needs exactly that attribution.
 *
 * The subject returned is the activity's `prov:used` target — for an explicit delta it is
 * the first triple's, which per-source batching makes the claim's own subject in practice.
 */
async function deriveDelta(
  x: Executor,
  change: NewChange,
): Promise<{ subject: Term; triples: StagedTriple[] }> {
  if (change.triples !== undefined)
    return { subject: iri(change.triples[0].s), triples: [...change.triples] };
  const subject = await resolveSubject(x, change);
  if (change.tag === "DEL") {
    const main = await matchQuads(
      x,
      { g: iri(MAIN_GRAPH), s: subject },
      { limit: 1000, offset: 0 },
    );
    return { subject, triples: main.rows.map((q) => toStagedTriple("del", q)) };
  }
  const cls = await lookup(x, KIND_CLASS_SQL, slug(change.kind));
  return {
    subject,
    triples: changeTriples(change, subject, cls).map((t) => toStagedTriple("add", t)),
  };
}

/**
 * Writes a staged delta into a branch: adds into the branch graph, dels into its
 * tombstone graph (sparql/branch.ts's union rule read backwards). Shared with
 * `store/merge.ts`, which replays a follow-up proposal's carried changes onto the
 * branch it mints for them.
 */
export async function writeDelta(
  x: Executor,
  branch: string,
  triples: readonly StagedTriple[],
): Promise<void> {
  const adds = triples.filter((t) => t.op === "add").map(toTriple);
  const dels = triples.filter((t) => t.op === "del").map(toTriple);
  if (adds.length > 0) await addQuads(x, branch, adds);
  if (dels.length > 0) await addQuads(x, delGraph(branch), dels);
}

const insertChange = async (
  x: Executor,
  id: string,
  change: NewChange,
  triples: readonly StagedTriple[] | null,
): Promise<ProposalChange | null> => {
  const { rows } = await x.query<{ change: ProposalChange }>(ADD_CHANGE_SQL, [
    id,
    change.tag,
    change.entity,
    change.kind,
    change.note,
    triples === null || triples.length === 0 ? null : JSON.stringify(triples),
    change.status ?? null,
    change.reviewNote ?? null,
    change.quote ?? null,
    change.confidence ?? null,
  ]);
  return rows.at(0)?.change ?? null;
};

async function stage(
  x: Executor,
  id: string,
  change: NewChange,
): Promise<ProposalChange | null> {
  // A candidate pre-scored 'rejected' at staging time (references a kind/connector
  // the ontology does not define) is recorded as a reviewable "no" — ABSOLUTE RULE:
  // nothing an AI extracts is ever applied to the graph, so a rejected claim writes
  // no branch quads and no PROV-O activity (there is no fact to attribute). Its delta
  // is not derived either: deriving one would mint an IRI for a claim being refused.
  if (change.status === "rejected")
    return insertChange(x, id, change, change.triples ?? null);
  // The branch lookup comes first now that the row records its own delta: a proposal
  // that has vanished has no branch, and returning null here is the same answer the
  // insert's `FROM proposal p WHERE p.id = $1` used to give.
  const meta = await x.query<BranchRow>(BRANCH_SQL, [id]);
  const row = meta.rows.at(0);
  if (row === undefined) return null;
  const { branch, author_id: author, intent } = row;
  const { subject, triples } = await deriveDelta(x, change);
  const staged = await insertChange(x, id, change, triples);
  if (staged === null) return null;
  await writeDelta(x, branch, triples);
  await recordActivity(x, {
    actorId: STAGING_AGENT,
    activity: "edit",
    target: subject.value,
    label: `Staged ${change.tag} “${change.entity}” on branch ${branch}`,
    used: [change.kind],
    generated: [change.note],
    // The AI staged it; the proposal's author is who it acted for, and the proposal's
    // intent is the plan it followed (.SPEC.md §4, and ProposalSchema.intent's own
    // "prov:hadPlan" description).
    onBehalfOf: author,
    plan: intent,
  });
  return staged;
}

/**
 * Human review of ONE staged change (P5): accept or reject, with a note. Rejecting
 * an already-accepted or already-staged (pending) change does not retract its quads
 * — those were written when it was staged, and un-staging is `POST .../merge`'s
 * SHACL gate refusing the whole proposal or a future DEL, not this endpoint's job.
 * `null` when there is no such (proposal, seq) pair.
 *
 * NOTIFIES THE PROPOSAL'S AUTHOR (2026-07-31 — Notifications write side, .SPEC.md
 * §11): "your change was reviewed" is exactly the review record this writes, so it
 * fires right after, in the same call, off the same row. Skipped when `actor` IS the
 * author — reviewing your own change tells you nothing you don't already know — and
 * gated on the author's own `notification_preference` (`createNotification`, which
 * looks that up).
 */
export function reviewNotification(
  proposalTitle: string,
  change: ProposalChange,
  status: "accepted" | "rejected",
  actor: string,
  reviewNote: string | undefined,
): NewNotification {
  const link = { section: "constitution", sub: "versions" };
  if (status === "accepted") {
    return {
      category: "approval",
      title: `Your change “${change.entity}” was accepted`,
      body: `${actor} accepted it in “${proposalTitle}”.`,
      context: "Versions",
      when: "Just now",
      link,
    };
  }
  return {
    category: "approval",
    title: `Your change “${change.entity}” was rejected`,
    body: `${actor} rejected it in “${proposalTitle}”: ${reviewNote ?? "no reason given"}. Revise and resubmit.`,
    context: "Versions",
    when: "Just now",
    link,
  };
}

export async function setChangeStatus(
  proposalId: string,
  seq: number,
  status: "accepted" | "rejected",
  reviewNote: string | undefined,
  actor: string,
  x: Executor = getPool(),
): Promise<ProposalChange | null> {
  const { rows } = await x.query<{ change: ProposalChange }>(
    `UPDATE proposal_change SET status = $3, review_note = COALESCE($4, review_note)
     WHERE proposal_id = $1 AND seq = $2
     RETURNING ${CHANGE_JSON} AS change`,
    [proposalId, seq, status, reviewNote ?? null],
  );
  const change = rows.at(0)?.change ?? null;
  if (change === null) return null;
  const { rows: propRows } = await x.query<{ author_id: string; title: string }>(
    `SELECT author_id, title FROM proposal WHERE id = $1`,
    [proposalId],
  );
  const proposal = propRows.at(0);
  if (proposal !== undefined && actor !== proposal.author_id) {
    await createNotification(
      proposal.author_id,
      "proposal-reviews",
      reviewNotification(proposal.title, change, status, actor, reviewNote),
      x,
    );
  }
  return change;
}

/**
 * Stages one change on a proposal branch: the `proposal_change` row, the branch quads
 * and the PROV-O activity, in ONE transaction. The caller has already refused a merged
 * proposal; a proposal that vanished in between simply inserts no row.
 *
 * `x` lets a caller supply its own transaction (a test that rolls back, a future
 * multi-change endpoint). Given one, this neither commits nor projects — both belong to
 * whoever owns the transaction.
 */
export async function addProposalChange(
  id: string,
  change: NewChange,
  x?: Executor,
): Promise<ProposalChange | null> {
  if (x !== undefined) return stage(x, id, change);
  const staged = await withTransaction((tx) => stage(tx, id, change));
  // After the COMMIT, never inside it: the projection replays what is committed.
  if (staged !== null) await projectWrite();
  return staged;
}
