// @vitest-environment node
/**
 * The SQL the versioning rework added, against real Postgres: a merge takes the
 * accepted changes, CARRIES the rest to a follow-up proposal (rows and quads), rejects
 * in place the seqs it was told to, and `publishVersion` stamps the changeset it froze.
 *
 * None of that is expressible against the fixture store — `CARRY_SQL`'s re-seq, the
 * `proposal_change_rejection_has_note` CHECK and the `published_in_version_id` FK are
 * database behaviour, and the unit tests deliberately reach only the pure halves
 * (`acceptedDelta`, `disposition` in merge.test.ts). Same rolled-back-transaction
 * discipline as roundtrip.test.ts, for the same reasons.
 */
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getPool } from "../db/pool";
import { matchQuads } from "../db/quads";
import { internTerm } from "../db/terms";

import { mergeProposal } from "./merge";
import { addProposalChange, findProposal, setChangeStatus } from "./proposals";
import { iri } from "./triples";
import { publishVersion } from "./versions";

const ID = "followup-probe";
const BRANCH = `urn:weave:branch:${ID}`;
const S = "https://ont.bellbird.coffee/system/followup-probe";
const P = "https://weave.io/ontology/note";
const ALL = { limit: 200, offset: 0 };
const MERGER = "Gareth Williams";

/** A change stating exactly one add, so each one's quads are individually countable. */
const change = (n: number) => ({
  entity: `Probe ${String(n)}`,
  kind: "system",
  tag: "ADD" as const,
  note: `probe change ${String(n)}`,
  triples: [
    {
      op: "add" as const,
      s: `${S}/${String(n)}`,
      p: P,
      o: { type: "literal" as const, value: `value ${String(n)}` },
    },
  ],
});

describe.skipIf(!process.env.DATABASE_URL)("merge follow-up + publish (Postgres)", () => {
  let tx: PoolClient;

  beforeAll(async () => {
    tx = await getPool().connect();
    await tx.query("BEGIN");
    const graphId = await internTerm(tx, iri(BRANCH));
    await tx.query(
      `INSERT INTO proposal (id, graph_id, title, author_id, intent, opened_label)
       VALUES ($1, $2, 'Follow-up probe', 'Rod Sampera', 'Prove the carry', 'today')`,
      [ID, graphId],
    );
    // seq 0 accepted, seq 1 rejected-at-merge, seq 2 and 3 carried.
    for (const n of [0, 1, 2, 3]) await addProposalChange(ID, change(n), tx);
    // "Rod Sampera" is the probe proposal's own author (see the INSERT above) — the
    // review is self-authored on purpose, so it fires no notification this suite
    // does not assert on.
    await setChangeStatus(ID, 0, "accepted", undefined, "Rod Sampera", tx);
  });

  afterAll(async () => {
    await tx.query("ROLLBACK");
    tx.release();
    await getPool().end();
  });

  it("merges only the accepted change, carrying the rest to a follow-up proposal", async () => {
    const result = await mergeProposal(ID, MERGER, { reject: [1] }, tx);
    expect(result?.merged).toBe(true);
    // ONE change accepted, so one triple in main — not the four the branch holds.
    expect(result?.added).toBe(1);
    expect(result?.rejected).toBe(1);
    expect(result?.movedToFollowUp).toBe(2);

    const merged = await findProposal(ID, tx);
    expect(merged?.status).toBe("merged");
    // The rejected one stays behind, with the reason the merge recorded for it —
    // `proposal_change_rejection_has_note` would refuse the row otherwise.
    expect(merged?.changes.map((c) => c.status)).toEqual(["accepted", "rejected"]);
    const notes = await tx.query<{ review_note: string }>(
      `SELECT review_note FROM proposal_change WHERE proposal_id = $1 AND status = 'rejected'`,
      [ID],
    );
    expect(notes.rows[0].review_note).toContain("Rejected without feedback");

    const followUp = await findProposal(result?.followUpId ?? "", tx);
    expect(followUp?.name).toBe("Follow-up probe — follow-up");
    expect(followUp?.status).toBe("open");
    // Re-seqed from 0, and still unreviewed — carrying is not deciding.
    expect(followUp?.changes.map((c) => c.entity)).toEqual(["Probe 2", "Probe 3"]);
    expect(followUp?.changes.map((c) => c.status)).toEqual(["pending", "pending"]);

    // The carried quads were replayed onto the follow-up's OWN branch, so it reads and
    // merges like any other proposal; the original branch keeps everything (rule 2).
    const carriedBranch = await matchQuads(
      tx,
      { g: iri(`urn:weave:branch:${followUp?.id ?? ""}`) },
      ALL,
    );
    expect(carriedBranch.total).toBe(2);
    expect(await matchQuads(tx, { g: iri(BRANCH) }, ALL)).toMatchObject({ total: 4 });
  });

  it("publishVersion stamps every merged-unpublished proposal with the version", async () => {
    const before = await findProposal(ID, tx);
    expect(before?.publishedInVersionId).toBeUndefined();

    const version = await publishVersion("Probe release.", MERGER, tx);
    const after = await findProposal(ID, tx);
    expect(after?.publishedInVersionId).toBe(version.id);

    // The follow-up is open, not merged, so publishing never claims it.
    const stillOpen = await tx.query<{ n: string }>(
      `SELECT count(*) AS n FROM proposal
       WHERE status <> 'merged' AND published_in_version_id IS NOT NULL`,
    );
    expect(stillOpen.rows[0].n).toBe("0");

    // And the note the timeline renders is the one publish was given.
    const stored = await tx.query<{ release_note: string }>(
      `SELECT release_note FROM model_version WHERE id = $1`,
      [version.id],
    );
    expect(stored.rows[0].release_note).toBe("Probe release.");
  });
});
