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
import { z } from "zod";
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
  axiomSeeds,
  checkpointIfDue,
  confidenceBand,
  distillClaims,
  draftAxiomsIfDue,
  finishSession,
  openingTurn,
  renderDraftAxioms,
  sessionDetail,
  shouldCheckpoint,
  TECHNIQUE_IS_EXPERIMENTAL,
  toInterviewClaim,
  assertAnswered,
  EmptyProbeError,
  usableClaims,
  usableItems,
  parseModelJson,
} from "./engine";
import { createSession, listUtterances } from "@/lib/store/interviews";
import type { AgentPrincipal } from "@/lib/mcp/tokens";

/** A turn's graph tools are bound to whoever is running the session. Nothing in
 * this suite executes a tool — the model is mocked — but the engine now needs a
 * principal to bind them to, and `null` is the "refuse every call" case. */
const PRINCIPAL: AgentPrincipal = {
  userId: "u1",
  role: "owner",
  tokenId: "session",
  label: "web session",
};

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

describe("renderDraftAxioms", () => {
  it("renders the empty-input sentinel when nothing is drafted", () => {
    expect(renderDraftAxioms([])).toBe("(none)");
  });

  it("joins drafted-axiom lines for the prompt input", () => {
    expect(renderDraftAxioms(["- Rule one.", "- Rule two."])).toBe(
      "- Rule one.\n- Rule two.",
    );
  });
});

describe("axiomSeeds", () => {
  it("seeds with just the topic when no claim is confirmed", () => {
    expect(
      axiomSeeds("Kitchen ownership", [
        {
          id: "1",
          sessionId: "s",
          utteranceId: "2",
          utteranceRef: "b2",
          text: "pending claim",
          confidence: 0.5,
          technique: "laddering",
          status: "pending",
          note: null,
          payload: {
            subject: "Kitchen",
            predicate: "owns",
            object: "Recipes",
            kind: "Team",
          },
        },
      ]),
    ).toEqual(["Kitchen ownership"]);
  });

  it("adds deduped subject/object labels from confirmed claims only", () => {
    expect(
      axiomSeeds("Kitchen ownership", [
        {
          id: "1",
          sessionId: "s",
          utteranceId: "2",
          utteranceRef: "b2",
          text: "confirmed one",
          confidence: 0.9,
          technique: "laddering",
          status: "confirmed",
          note: null,
          payload: {
            subject: "Kitchen",
            predicate: "owns",
            object: "Recipes",
            kind: "Team",
          },
        },
        {
          id: "2",
          sessionId: "s",
          utteranceId: "3",
          utteranceRef: "b3",
          text: "confirmed two, same subject",
          confidence: 0.9,
          technique: "laddering",
          status: "confirmed",
          note: null,
          payload: {
            subject: "Kitchen",
            predicate: "owns",
            object: "Batches",
            kind: "Team",
          },
        },
      ]),
    ).toEqual(["Kitchen ownership", "Kitchen", "Recipes", "Batches"]);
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
    const opening = await openingTurn(tx, session.id, PRINCIPAL);
    expect(opening.speaker).toBe("ai");
    expect(opening.text).toContain("kitchen team");

    const detail = await sessionDetail(tx, session.id);
    expect(detail?.transcript).toHaveLength(1);
    expect(detail?.experimental).toBe(false);
  });

  it("hands the probe graph tools instead of a precomputed snapshot of the graph", async () => {
    complete.mockResolvedValueOnce("Who signs off a refund?");
    const session = await createSession(tx, {
      topic: "Refunds",
      technique: "laddering",
      subject: "Nell Ashworth",
      createdBy: "Rod Sampera",
    });
    await openingTurn(tx, session.id, PRINCIPAL);

    const [, prompt, , opts] = complete.mock.calls[0] as [
      string,
      string,
      unknown,
      { tools?: Record<string, unknown> },
    ];
    // prompts/interview.probe.md's `tools:` line, reaching the model call.
    expect(Object.keys(opts.tools ?? {})).toEqual([
      "search",
      "get_entity",
      "neighborhood",
      "glossary_lookup",
    ]);
    // And NOTHING precomputed: the old shape pasted an ontologySummary() dump
    // into every turn, which is what stopped a probe checking a name the expert
    // had just said. The prompt must not carry one back in.
    expect(prompt).not.toContain("Connectors (predicates between instances)");
    expect(prompt).not.toContain("graph_context");
  });

  it("distills a claim from an SME utterance and checkpoints at the boundary", async () => {
    complete.mockResolvedValueOnce("Tell me more about that.");
    const session = await createSession(tx, {
      topic: "Kitchen ownership",
      technique: "laddering",
      subject: "Nell Ashworth",
      createdBy: "Rod Sampera",
    });
    await openingTurn(tx, session.id, PRINCIPAL);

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

  it("passes (none) for draft_axioms when nothing is drafted", async () => {
    complete.mockResolvedValueOnce("Opening question.");
    const session = await createSession(tx, {
      topic: "Cold-chain batch logging",
      technique: "laddering",
      subject: "Nell Ashworth",
      createdBy: "Rod Sampera",
    });
    await openingTurn(tx, session.id, PRINCIPAL);
    const probeCall = complete.mock.calls.at(-1);
    expect(probeCall?.[1] as string).toContain(
      "Rules drafted from this conversation, not yet confirmed by the expert:\n\n(none)",
    );
  });

  it("drafts axioms only at a checkpoint boundary", async () => {
    complete.mockResolvedValueOnce("Opening question.");
    const session = await createSession(tx, {
      topic: "Cold-chain batch logging",
      technique: "laddering",
      subject: "Nell Ashworth",
      createdBy: "Rod Sampera",
    });
    await openingTurn(tx, session.id, PRINCIPAL); // 1 utterance — below the boundary
    expect(await draftAxiomsIfDue(tx, session.id)).toEqual([]);
  });

  it("feeds pending axiom drafts into the next probe turn", async () => {
    complete.mockResolvedValueOnce("Walk me through what happens to a batch.");
    const session = await createSession(tx, {
      topic: "Cold-chain batch logging",
      technique: "laddering",
      subject: "Nell Ashworth",
      createdBy: "Rod Sampera",
    });
    await openingTurn(tx, session.id, PRINCIPAL); // utterance 1

    const { appendUtterance: append } = await import("@/lib/store/interviews");
    await append(tx, session.id, "sme", "It goes straight in the walk-in."); // 2
    await append(tx, session.id, "ai", "Tell me more."); // 3
    await append(
      tx,
      session.id,
      "sme",
      "Every batch needs a temperature log before it goes on the line.",
    ); // 4
    await append(tx, session.id, "ai", "Got it."); // 5
    await append(tx, session.id, "sme", "That's just how we do it here."); // 6 — boundary

    // draftAxiomsIfDue's axiom.propose call, inside checkpointIfDue:
    complete.mockResolvedValueOnce(
      JSON.stringify({
        axioms: [
          {
            kind: "vocabulary",
            label: "Every batch needs a temperature log",
            body: "<urn:weave:example:batch> a <urn:weave:example:Rule> .",
            quote: "Every batch needs a temperature log before it goes on the line.",
            confidence: 0.8,
          },
        ],
      }),
    );
    // distillClaims's interview.claim call, still inside checkpointIfDue:
    complete.mockResolvedValueOnce(JSON.stringify({ claims: [] }));

    await checkpointIfDue(tx, session.id);

    // next probe turn — the drafted-but-unconfirmed axiom feeds interview.probe
    complete.mockResolvedValueOnce(
      "You said every batch needs a temperature log. Every batch, or only chilled?",
    );
    await openingTurn(tx, session.id, PRINCIPAL);
    const probeCall = complete.mock.calls.at(-1);
    expect(probeCall?.[1] as string).toContain("- Every batch needs a temperature log");
  });

  it("actOnClaim auto-rejects a claim naming an undefined kind, never staging it", async () => {
    const session = await createSession(tx, {
      topic: "Kitchen ownership",
      technique: "laddering",
      subject: "Nell Ashworth",
      createdBy: "Rod Sampera",
    });
    complete.mockResolvedValueOnce("Opening.");
    const opening = await openingTurn(tx, session.id, PRINCIPAL);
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
    const opening = await openingTurn(tx, session.id, PRINCIPAL);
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
    await openingTurn(tx, session.id, PRINCIPAL);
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
    const opening = await openingTurn(tx, session.id, PRINCIPAL);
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

describe("assertAnswered", () => {
  /*
   * complete.ts records the measurement this guards: a weak model handed tool
   * definitions prints a tool call as JSON in its text rather than calling it.
   * An interview persists the reply as the interviewer's next question, so the
   * blob would be shown to the expert and re-read as transcript every turn after.
   */
  it("refuses a tool call printed as text", () => {
    const blob = '{"name":"search","arguments":{"query":"reconciliation"}}';
    expect(() => assertAnswered(blob)).toThrow(EmptyProbeError);
    expect(() => assertAnswered(blob)).toThrow(/tool call as text/);
  });

  it("refuses an array of tool calls too", () => {
    expect(() =>
      assertAnswered('[{"function":{"name":"get_entity"},"arguments":{}}]'),
    ).toThrow(EmptyProbeError);
  });

  it("refuses an empty or whitespace-only reply", () => {
    expect(() => assertAnswered("   \n ")).toThrow(/returned nothing/);
  });

  it("passes an ordinary probe, including one that merely mentions JSON", () => {
    expect(assertAnswered("  Why does that step matter?  ")).toBe(
      "Why does that step matter?",
    );
    const prose = 'You mentioned a {"name"} field — what goes in it?';
    expect(assertAnswered(prose)).toBe(prose);
  });
});

describe("usableClaims", () => {
  const good = {
    subject: "Barista",
    predicate: "assignment",
    object: "Make drink",
    kind: "actor",
    quote: "the barista makes the drink",
    utterance_ids: ["u1"],
    confidence: 0.8,
  };

  /*
   * A hard parse over the batch meant one bad field discarded every claim in the
   * checkpoint and, because the throw travelled past appendUtterance, the
   * expert's answer too. Measured: a model returned `unknown_type: false`.
   */
  it("keeps the good claims and drops only the malformed one", () => {
    const result = usableClaims({
      claims: [good, { ...good, subject: "Chef", unknown_type: false }],
    });
    expect(result.claims).toHaveLength(1);
    expect(result.claims[0].subject).toBe("Barista");
    expect(result.dropped).toBe(1);
  });

  it("survives a batch where every claim is malformed", () => {
    const result = usableClaims({ claims: [{ nonsense: true }, 42] });
    expect(result.claims).toEqual([]);
    expect(result.dropped).toBe(2);
  });

  it("returns nothing rather than throwing when the envelope itself is wrong", () => {
    expect(usableClaims({ notClaims: [] })).toEqual({ claims: [], dropped: 0 });
    expect(usableClaims("garbage")).toEqual({ claims: [], dropped: 0 });
  });
});

describe("parseModelJson", () => {
  /*
   * Both checkpoint passes used a bare `JSON.parse`. A shim run proved the cost:
   * the throw travelled out of the utterances route, so the turn produced no
   * reply and no claims while the expert's own utterance was already saved, and
   * the transcript showed two consecutive expert lines.
   */
  it("returns null instead of throwing on a body that is not JSON", () => {
    expect(parseModelJson("I'm afraid I can't do that.")).toBeNull();
    expect(parseModelJson("")).toBeNull();
  });

  it("still unfences a normal fenced reply", () => {
    expect(parseModelJson('```json\n{"axioms":[]}\n```')).toEqual({ axioms: [] });
  });
});

describe("usableItems", () => {
  const schema = z.object({ label: z.string().min(1) });

  it("salvages the well-formed items under any envelope key", () => {
    const { items, dropped } = usableItems(
      { axioms: [{ label: "ok" }, { label: 42 }, null] },
      "axioms",
      schema,
    );
    expect(items).toEqual([{ label: "ok" }]);
    expect(dropped).toBe(2);
  });

  it("returns nothing rather than throwing when the reply could not be parsed", () => {
    expect(usableItems(null, "axioms", schema)).toEqual({ items: [], dropped: 0 });
  });
});
