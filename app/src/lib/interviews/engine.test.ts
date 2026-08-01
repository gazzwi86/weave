// @vitest-environment node
/**
 * The session engine, in two parts:
 *  - pure helpers (confidenceBand, shouldCheckpoint, toInterviewClaim) — no I/O,
 *    run every time.
 *  - the turn-taking / distillation / confirmation flow against the live Postgres,
 *    same convention as src/lib/store/roundtrip.test.ts: ONE transaction, rolled
 *    back, never committed (the dev DB is shared). `complete` is mocked throughout
 *    — .SPEC.md §10: never call the real model in tests.
 */
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const complete = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai/complete", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/complete")>()),
  // The stub answers with the model TEXT; the router wraps that in usage,
  // which is pinned in ai/complete.test.ts rather than in every caller suite.
  complete: async (...args: unknown[]) => ({
    text: (await complete(...args)) as string,
    model: "test-model",
    provider: "Test",
    inputTokens: 0,
    outputTokens: 0,
  }),
}));

import { getPool } from "@/lib/db/pool";

import {
  actOnClaim,
  checkpointIfDue,
  confidenceBand,
  distillClaims,
  finishSession,
  openingTurn,
  sessionDetail,
  shouldCheckpoint,
  TECHNIQUE_IS_EXPERIMENTAL,
  toInterviewClaim,
} from "./engine";
import { createSession, listUtterances } from "@/lib/store/interviews";

describe("confidenceBand", () => {
  it("bands at the documented thresholds (>=0.8 High, >=0.5 Medium, else Low)", () => {
    expect(confidenceBand(0.8)).toBe("High");
    expect(confidenceBand(0.79)).toBe("Medium");
    expect(confidenceBand(0.5)).toBe("Medium");
    expect(confidenceBand(0.49)).toBe("Low");
    expect(confidenceBand(0)).toBe("Low");
  });
});

describe("shouldCheckpoint", () => {
  it("fires every CHECKPOINT_EVERY (6) utterances, never at zero", () => {
    expect(shouldCheckpoint(0)).toBe(false);
    for (let n = 1; n < 6; n++) expect(shouldCheckpoint(n)).toBe(false);
    expect(shouldCheckpoint(6)).toBe(true);
    expect(shouldCheckpoint(12)).toBe(true);
    expect(shouldCheckpoint(7)).toBe(false);
  });
});

describe("TECHNIQUE_IS_EXPERIMENTAL", () => {
  it("labels the untuned techniques, not the tuned ones", () => {
    expect(TECHNIQUE_IS_EXPERIMENTAL("laddering")).toBe(false);
    expect(TECHNIQUE_IS_EXPERIMENTAL("teach-back")).toBe(false);
    expect(TECHNIQUE_IS_EXPERIMENTAL("critical-incident")).toBe(true);
    expect(TECHNIQUE_IS_EXPERIMENTAL("card-sort")).toBe(true);
    expect(TECHNIQUE_IS_EXPERIMENTAL("walkthrough")).toBe(true);
  });
});

describe("toInterviewClaim", () => {
  it("maps the store row onto the wire shape, band computed from confidence", () => {
    const wire = toInterviewClaim({
      id: "1",
      sessionId: "s",
      utteranceId: "2",
      utteranceRef: "b2",
      text: "The kitchen owns Recipes.",
      confidence: 0.9,
      technique: "laddering",
      status: "pending",
      note: null,
      payload: { subject: "Kitchen", predicate: "owns", object: "Recipes", kind: "Team" },
    });
    expect(wire).toEqual({
      id: "1",
      sentence: "The kitchen owns Recipes.",
      confidence: 0.9,
      band: "High",
      technique: "laddering",
      utterance: "b2",
      status: "pending",
      note: undefined,
    });
  });
});

describe.skipIf(!process.env.DATABASE_URL)("the session engine (Postgres)", () => {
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

  it("opens a session with an AI opening turn, from a mocked probe reply", async () => {
    complete.mockResolvedValueOnce("What does the kitchen team actually own?");
    const session = await createSession(tx, {
      topic: "Kitchen ownership",
      technique: "laddering",
      subject: "Nell Ashworth",
      createdBy: "Rod Sampera",
    });
    const opening = await openingTurn(tx, session.id);
    expect(opening.speaker).toBe("ai");
    expect(opening.text).toContain("kitchen team");

    const detail = await sessionDetail(tx, session.id);
    expect(detail?.transcript).toHaveLength(1);
    expect(detail?.experimental).toBe(false);
  });

  it("distills a claim from an SME utterance and checkpoints at the boundary", async () => {
    complete.mockResolvedValueOnce("Tell me more about that.");
    const session = await createSession(tx, {
      topic: "Kitchen ownership",
      technique: "laddering",
      subject: "Nell Ashworth",
      createdBy: "Rod Sampera",
    });
    await openingTurn(tx, session.id);

    complete.mockResolvedValueOnce(
      JSON.stringify({
        claims: [
          {
            subject: "Kitchen",
            predicate: "owns",
            object: "Recipes",
            kind: "Team",
            quote: "the kitchen owns all the recipes",
            utterance_ids: ["b2"],
            confidence: 0.91,
          },
        ],
      }),
    );
    const utterances = await (
      await import("@/lib/store/interviews")
    )
      .appendUtterance(tx, session.id, "sme", "the kitchen owns all the recipes")
      .then(async () => listUtterances(tx, session.id));
    const distilled = await distillClaims(tx, session.id, utterances.slice(1));
    expect(distilled).toHaveLength(1);
    expect(distilled[0].confidence).toBeCloseTo(0.91);

    // checkpointIfDue is a no-op below the boundary
    expect(await checkpointIfDue(tx, session.id)).toEqual([]);
  });

  it("actOnClaim auto-rejects a claim naming an undefined kind, never staging it", async () => {
    const session = await createSession(tx, {
      topic: "Kitchen ownership",
      technique: "laddering",
      subject: "Nell Ashworth",
      createdBy: "Rod Sampera",
    });
    complete.mockResolvedValueOnce("Opening.");
    const opening = await openingTurn(tx, session.id);
    const { insertClaim } = await import("@/lib/store/interviews");
    const claimId = await insertClaim(
      tx,
      session.id,
      opening.id,
      "Fabrication owns Widgets.",
      0.7,
      "laddering",
      {
        subject: "Fabrication",
        predicate: "owns",
        object: "Widgets",
        kind: "NoSuchKind",
      },
    );

    const result = await actOnClaim(tx, session.id, claimId, { action: "confirm" });
    expect(result?.status).toBe("rejected");
    expect(result?.note).toContain("NoSuchKind");
  });

  it("actOnClaim reject path records the SME's note, no proposal touched", async () => {
    const session = await createSession(tx, {
      topic: "Kitchen ownership",
      technique: "laddering",
      subject: "Nell Ashworth",
      createdBy: "Rod Sampera",
    });
    complete.mockResolvedValueOnce("Opening.");
    const opening = await openingTurn(tx, session.id);
    const { insertClaim } = await import("@/lib/store/interviews");
    const claimId = await insertClaim(
      tx,
      session.id,
      opening.id,
      "A claim nobody confirmed.",
      0.6,
      "laddering",
      { subject: "X", predicate: "y", object: "Z", kind: "NoSuchKind" },
    );
    const result = await actOnClaim(tx, session.id, claimId, {
      action: "reject",
      note: "Not what I said.",
    });
    expect(result).toEqual({
      id: claimId,
      status: "rejected",
      sentence: "A claim nobody confirmed.",
      note: "Not what I said.",
    });
  });

  it("finishSession drafts a narrative and completes the session", async () => {
    const session = await createSession(tx, {
      topic: "Kitchen ownership",
      technique: "teach-back",
      subject: "Nell Ashworth",
      createdBy: "Rod Sampera",
    });
    complete.mockResolvedValueOnce("Opening question.");
    await openingTurn(tx, session.id);
    complete.mockResolvedValueOnce("# Kitchen ownership\n\nThe kitchen owns recipes.");
    const draft = await finishSession(tx, session.id);
    expect(draft).toContain("Kitchen ownership");

    const detail = await sessionDetail(tx, session.id);
    expect(detail?.status).toBe("complete");
  });

  it("actOnClaim returns null for an already-resolved claim", async () => {
    const session = await createSession(tx, {
      topic: "Kitchen ownership",
      technique: "laddering",
      subject: "Nell Ashworth",
      createdBy: "Rod Sampera",
    });
    complete.mockResolvedValueOnce("Opening.");
    const opening = await openingTurn(tx, session.id);
    const { insertClaim } = await import("@/lib/store/interviews");
    const claimId = await insertClaim(
      tx,
      session.id,
      opening.id,
      "Once rejected, stays rejected.",
      0.6,
      "laddering",
      { subject: "X", predicate: "y", object: "Z", kind: "NoSuchKind" },
    );
    await actOnClaim(tx, session.id, claimId, { action: "reject" });
    expect(await actOnClaim(tx, session.id, claimId, { action: "reject" })).toBeNull();
  });
});
