/**
 * Applying a review batch — axioms-and-reasoner.md decision 3 ("review by
 * rule, not by fact") and §19.7 task 3. One derivation run may have fired
 * facts under several axioms; Apply stages ONE proposal, but ONE
 * `addProposalChange` call per axiom inside it, because the change's
 * `note` names the rule that produced it — "43 facts is one decision, not
 * 43", but a run covering two rules is two decisions on one proposal.
 *
 * There is no `INFER` change tag (warning 1): `ChangeTagSchema` stays
 * `ADD | MOD | DEL | PAGE`, frozen. A derived fact is always a new triple
 * the reasoner has not seen contradicted, so it stages as an ordinary
 * `ADD` — the axiom is named in the change's `note`, not in a new tag.
 */
import type { Executor } from "../db/pool";
import { withTransaction } from "../db/pool";
import type { StagedTriple } from "../schemas/proposals";
import { createProposal, addProposalChange } from "../store/proposals";
import { PROV, recordActivity } from "../store/provenance";

import { excludeFacts, getRunWithFacts, type DerivedFactRow } from "./store";

export interface ApplyResult {
  proposalId: string;
  applied: number;
  excluded: number;
}

export function toStagedTriple(f: DerivedFactRow): StagedTriple {
  if (f.oKind === "BlankNode") {
    throw new Error(
      `derived fact ${f.runId}#${String(f.seq)} has a blank-node object — cannot stage`,
    );
  }
  return {
    op: "add",
    s: f.s,
    p: f.p,
    o: {
      type: f.oKind === "Literal" ? "literal" : "iri",
      value: f.o,
      datatype: f.oDatatype === "" ? undefined : f.oDatatype,
      lang: f.oLang === "" ? undefined : f.oLang,
    },
  };
}

export function humanizeAxiomIri(iri: string): string {
  const cut = Math.max(iri.lastIndexOf("/"), iri.lastIndexOf("#"), iri.lastIndexOf(":"));
  return cut === -1 ? iri : iri.slice(cut + 1);
}

/** `<subject> prov:wasDerivedFrom <source>`, staged into the SAME change as the fact
 *  it stamps — merges atomically with it, so a triple in main can never end up
 *  provenanced without the fact it provenances, or vice versa. */
function derivedFromTriple(subject: string, source: string): StagedTriple {
  return {
    op: "add",
    s: subject,
    p: `${PROV}wasDerivedFrom`,
    o: { type: "iri", value: source },
  };
}

/** `urn:weave:derivation-run:<id>` — the IRI a run is known by outside the ledger's
 *  own bare-id column. Minted here rather than passed a bare `runId`: `recordActivity`
 *  projects `used`/`generated` as PROV-O IRIs and silently drops anything that is not
 *  an absolute IRI (provenance.ts), so a bare id would vanish from the exported graph
 *  instead of linking the run. */
const runIri = (runId: string): string => `urn:weave:derivation-run:${runId}`;

async function runApply(
  runId: string,
  actor: string,
  exclude: readonly number[] | undefined,
  x: Executor,
): Promise<ApplyResult | null> {
  const run = await getRunWithFacts(runId, x);
  if (run === null) return null;

  const excluded =
    exclude !== undefined && exclude.length > 0
      ? await excludeFacts(runId, exclude, actor, "excluded before apply", x)
      : 0;

  const pending = (await getRunWithFacts(runId, x))?.facts.filter(
    (f) => f.status === "pending",
  );
  const facts = pending ?? [];
  if (facts.length === 0) {
    return { proposalId: "", applied: 0, excluded };
  }

  const byAxiom = new Map<string, DerivedFactRow[]>();
  for (const f of facts) {
    const bucket = byAxiom.get(f.axiomIri);
    if (bucket === undefined) byAxiom.set(f.axiomIri, [f]);
    else bucket.push(f);
  }

  const proposal = await createProposal(
    `Derivations from run ${runId}`,
    `Applies ${String(facts.length)} fact(s) fired by ${String(byAxiom.size)} axiom(s) in derivation run ${runId}.`,
    actor,
    x,
  );
  const runUri = runIri(runId);

  for (const [axiomIri, axiomFacts] of byAxiom) {
    const label = humanizeAxiomIri(axiomIri);
    // Every applied fact is stamped `prov:wasDerivedFrom` its axiom and its run, so a
    // merged triple stays distinguishable from a hand-asserted one (council item 8) —
    // the note said which rule fired it, but a note is prose, not a graph edge. One
    // stamp pair per distinct subject: several facts under one axiom sharing a
    // subject would otherwise restage the identical pair once per fact.
    const stamps = [...new Set(axiomFacts.map((f) => f.s))].flatMap((s) => [
      derivedFromTriple(s, axiomIri),
      derivedFromTriple(s, runUri),
    ]);
    await addProposalChange(
      proposal.id,
      {
        entity: label,
        kind: "Derivation",
        tag: "ADD",
        note: `Derived by ${label} (${axiomIri}).`,
        triples: [...axiomFacts.map(toStagedTriple), ...stamps],
      },
      x,
    );
  }

  await x.query(
    `UPDATE derived_fact SET status = 'applied'
     WHERE run_id = $1 AND seq = ANY($2::int[])`,
    [runId, facts.map((f) => f.seq)],
  );

  await recordActivity(x, {
    actorId: actor,
    activity: "edit",
    target: `urn:weave:branch:${proposal.id}`,
    label: `Applied ${String(facts.length)} derived fact(s) from run ${runId}`,
    used: [runUri, ...byAxiom.keys()],
    generated: [`urn:weave:branch:${proposal.id}`],
  });

  return { proposalId: proposal.id, applied: facts.length, excluded };
}

/** Stages every still-pending fact from `runId` (after excluding `exclude`,
 *  if given) as one proposal, one change per axiom. Returns `null` if the
 *  run does not exist. Marks applied facts `derived_fact.status = 'applied'`
 *  and appends one PROV-O activity (`used`: the run and every axiom applied,
 *  `generated`: the proposal).
 *
 *  The proposal, its per-axiom changes, the `derived_fact` status update and the PROV
 *  row are one decision, not four independent writes: given an executor, this runs
 *  on it directly (the caller already owns a transaction — MCP's tool context);
 *  given none, it opens exactly one and every write above runs inside it. Same split
 *  `createProposal`/`setMemberRole` already use. */
export async function applyRun(
  runId: string,
  actor: string,
  exclude?: readonly number[],
  x?: Executor,
): Promise<ApplyResult | null> {
  if (x !== undefined) return runApply(runId, actor, exclude, x);
  return withTransaction((tx) => runApply(runId, actor, exclude, tx));
}
