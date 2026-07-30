// @vitest-environment node
/**
 * The P5-additive session-engine store (createSession .. confirmClaimRow) against
 * the live Postgres — same convention as roundtrip.test.ts: ONE rolled-back
 * transaction, never committed. `interviewsSlice` (the frozen GET /interviews
 * contract) is intentionally NOT re-tested here — it has no new callers and this
 * file's only job is the additive surface below it.
 */
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getPool } from "../db/pool";
import { internTerm } from "../db/terms";
import { iri } from "./triples";

import {
  appendUtterance,
  claimsForSession,
  completeSession,
  createSession,
  getClaim,
  getSessionMeta,
  insertClaim,
  listUtterances,
  rejectClaimRow,
  setSessionProposal,
  undistilledUtterances,
} from "./interviews";

describe.skipIf(!process.env.DATABASE_URL)("interviews session store (Postgres)", () => {
  let tx: PoolClient;

  beforeAll(async () => {
    tx = await getPool().connect();
    await tx.query("BEGIN");
  });
  afterAll(async () => {
    await tx.query("ROLLBACK");
    tx.release();
    await getPool().end();
  });

  it("creates a session and reads it back", async () => {
    const session = await createSession(tx, {
      topic: "Menu pricing",
      technique: "teach-back",
      subject: "Ilse Beek",
      createdBy: "Rod Sampera",
    });
    expect(session.status).toBe("in_progress");
    expect(session.proposalId).toBeNull();

    const read = await getSessionMeta(tx, session.id);
    expect(read).toEqual(session);
    expect(await getSessionMeta(tx, "does-not-exist")).toBeNull();
  });

  it("appends utterances in order and refs them b1, b2, ...", async () => {
    const session = await createSession(tx, {
      topic: "Menu pricing",
      technique: "teach-back",
      subject: "Ilse Beek",
      createdBy: "Rod Sampera",
    });
    const first = await appendUtterance(tx, session.id, "ai", "What sets a price?");
    const second = await appendUtterance(tx, session.id, "sme", "Cost plus a margin.");
    expect(first.ref).toBe("b1");
    expect(second.ref).toBe("b2");

    const all = await listUtterances(tx, session.id);
    expect(all.map((u) => u.ref)).toEqual(["b1", "b2"]);
  });

  it("undistilledUtterances excludes anything a claim already cites", async () => {
    const session = await createSession(tx, {
      topic: "Menu pricing",
      technique: "teach-back",
      subject: "Ilse Beek",
      createdBy: "Rod Sampera",
    });
    const u1 = await appendUtterance(tx, session.id, "sme", "Cost plus a margin.");
    const u2 = await appendUtterance(tx, session.id, "sme", "Seasonal items float.");
    expect(
      (await undistilledUtterances(tx, session.id))
        .map((u) => u.id)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual([u1.id, u2.id].sort((a, b) => a.localeCompare(b)));

    await insertClaim(
      tx,
      session.id,
      u1.id,
      "Price is cost plus a margin.",
      0.8,
      "teach-back",
      {
        subject: "Price",
        predicate: "isDerivedFrom",
        object: "Cost plus margin",
        kind: "Concept",
      },
    );
    const remaining = await undistilledUtterances(tx, session.id);
    expect(remaining.map((u) => u.id)).toEqual([u2.id]);
  });

  it("insertClaim / getClaim / claimsForSession round-trip the payload", async () => {
    const session = await createSession(tx, {
      topic: "Menu pricing",
      technique: "teach-back",
      subject: "Ilse Beek",
      createdBy: "Rod Sampera",
    });
    const u = await appendUtterance(tx, session.id, "sme", "Cost plus a margin.");
    const claimId = await insertClaim(
      tx,
      session.id,
      u.id,
      "Price is cost plus a margin.",
      0.83,
      "teach-back",
      {
        subject: "Price",
        predicate: "isDerivedFrom",
        object: "Cost plus margin",
        kind: "Concept",
      },
    );

    const claim = await getClaim(tx, session.id, claimId);
    expect(claim).toMatchObject({
      id: claimId,
      utteranceRef: "b1",
      text: "Price is cost plus a margin.",
      confidence: 0.83,
      status: "pending",
      payload: {
        subject: "Price",
        predicate: "isDerivedFrom",
        object: "Cost plus margin",
        kind: "Concept",
      },
    });
    expect(await getClaim(tx, session.id, "999999999")).toBeNull();

    const all = await claimsForSession(tx, session.id);
    expect(all.map((c) => c.id)).toEqual([claimId]);
  });

  // confirmClaimRow itself is exercised end-to-end in engine.test.ts's actOnClaim
  // tests — it needs a real proposal_change row FK'd in (interview_claim_confirmed_
  // has_change), which only the engine's full confirm flow legitimately produces.
  it("rejectClaimRow sets status + note", async () => {
    const session = await createSession(tx, {
      topic: "Menu pricing",
      technique: "teach-back",
      subject: "Ilse Beek",
      createdBy: "Rod Sampera",
    });
    const u = await appendUtterance(tx, session.id, "sme", "Cost plus a margin.");
    const claimId = await insertClaim(
      tx,
      session.id,
      u.id,
      "Price is cost plus a margin.",
      0.83,
      "teach-back",
      {
        subject: "Price",
        predicate: "isDerivedFrom",
        object: "Cost plus margin",
        kind: "Concept",
      },
    );
    await rejectClaimRow(tx, claimId, "Not confirmed by the SME.");
    const rejected = await getClaim(tx, session.id, claimId);
    expect(rejected).toMatchObject({
      status: "rejected",
      note: "Not confirmed by the SME.",
    });
  });

  it("setSessionProposal / completeSession update the session row", async () => {
    const session = await createSession(tx, {
      topic: "Menu pricing",
      technique: "teach-back",
      subject: "Ilse Beek",
      createdBy: "Rod Sampera",
    });
    // setSessionProposal FKs into `proposal`, so this needs a real row —
    // same minimal insert roundtrip.test.ts uses to open a branch.
    const graphId = await internTerm(tx, iri(`urn:weave:branch:interview-${session.id}`));
    await tx.query(
      `INSERT INTO proposal (id, graph_id, title, author_id, intent, opened_label)
       VALUES ($1, $2, $3, $4, $5, 'today')`,
      [
        `interview-${session.id}`,
        graphId,
        "Interview: Menu pricing",
        "Rod Sampera",
        "test",
      ],
    );
    await setSessionProposal(tx, session.id, `interview-${session.id}`);
    expect((await getSessionMeta(tx, session.id))?.proposalId).toBe(
      `interview-${session.id}`,
    );

    await completeSession(tx, session.id);
    expect((await getSessionMeta(tx, session.id))?.status).toBe("complete");
  });
});
