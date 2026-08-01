// @vitest-environment node
/**
 * `actOnClaim` (CRAP 90.0, CC 9 — see .SPEC.md §10) with a fake Executor: no
 * DATABASE_URL, so this counts in the no-DB quality gate the DB-gated scenarios
 * in engine.test.ts cannot reach. Every store function it calls is mocked
 * (same pattern as src/lib/mcp/tools.test.ts); the raw `x.query` calls that live
 * IN this file (lookupDefined/lookupByLabel/ensureProposal's INSERT/the
 * proposal_change SELECT) are answered in call order by a fake Executor, the
 * way src/lib/store/readability.test.ts fakes one.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Executor } from "@/lib/db/pool";
import type { ClaimRow, SessionMeta } from "@/lib/store/interviews";

const getClaim = vi.hoisted(() => vi.fn());
const getSessionMeta = vi.hoisted(() => vi.fn());
const rejectClaimRow = vi.hoisted(() => vi.fn());
const confirmClaimRow = vi.hoisted(() => vi.fn());
const setSessionProposal = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/interviews", () => ({
  getClaim,
  getSessionMeta,
  rejectClaimRow,
  confirmClaimRow,
  setSessionProposal,
  appendUtterance: vi.fn(),
  claimsForSession: vi.fn(),
  insertClaim: vi.fn(),
  listUtterances: vi.fn(),
  completeSession: vi.fn(),
}));

const addProposalChange = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/proposals", () => ({ addProposalChange }));

const renderClaimSentence = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/readability", () => ({ renderClaimSentence }));

const ontologySummary = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/ontology", () => ({ ontologySummary }));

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

const renderPrompt = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prompts", () => ({ renderPrompt }));

const internTerm = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db/terms", () => ({ internTerm }));

const { actOnClaim } = await import("./engine");

const SESSION: SessionMeta = {
  id: "s1",
  topic: "Kitchen ownership",
  technique: "laddering",
  subject: "Nell Ashworth",
  createdBy: "Rod Sampera",
  status: "in_progress",
  proposalId: "p1",
};

const CLAIM: ClaimRow = {
  id: "c1",
  sessionId: "s1",
  utteranceId: "u1",
  utteranceRef: "b1",
  text: "The kitchen owns Recipes.",
  confidence: 0.9,
  technique: "laddering",
  status: "pending",
  note: null,
  payload: { subject: "Kitchen", predicate: "owns", object: "Recipes", kind: "Team" },
};

/** Fake Executor whose `query` returns each queued row set in call order. */
function fakeExecutor(...rowSets: unknown[][]): Executor {
  const query = vi.fn();
  for (const rows of rowSets) {
    query.mockResolvedValueOnce({ rows });
  }
  return { query };
}

describe("actOnClaim", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("returns null when the claim does not exist", async () => {
    getClaim.mockResolvedValueOnce(null);
    const x = fakeExecutor();
    expect(await actOnClaim(x, "s1", "missing", { action: "confirm" })).toBeNull();
    expect(getSessionMeta).not.toHaveBeenCalled();
  });

  it("returns null when the claim is already resolved", async () => {
    getClaim.mockResolvedValueOnce({ ...CLAIM, status: "confirmed" });
    const x = fakeExecutor();
    expect(await actOnClaim(x, "s1", "c1", { action: "confirm" })).toBeNull();
  });

  it("rejects with the default note when no note is given", async () => {
    getClaim.mockResolvedValueOnce(CLAIM);
    const x = fakeExecutor();
    const result = await actOnClaim(x, "s1", "c1", { action: "reject" });
    expect(result).toEqual({
      id: "c1",
      status: "rejected",
      sentence: CLAIM.text,
      note: "Rejected by the SME.",
    });
    expect(rejectClaimRow).toHaveBeenCalledWith(x, "c1", "Rejected by the SME.");
  });

  it("rejects with the SME's own note", async () => {
    getClaim.mockResolvedValueOnce(CLAIM);
    const x = fakeExecutor();
    const result = await actOnClaim(x, "s1", "c1", {
      action: "reject",
      note: "Not what I said.",
    });
    expect(result?.note).toBe("Not what I said.");
  });

  it("auto-rejects a confirm naming an undefined kind, never touching the proposal", async () => {
    getClaim.mockResolvedValueOnce(CLAIM);
    const x = fakeExecutor([]); // lookupDefined(kind) -> not found
    const result = await actOnClaim(x, "s1", "c1", { action: "confirm" });
    expect(result?.status).toBe("rejected");
    expect(result?.note).toContain("Team");
    expect(result?.note).toContain("does not define");
    expect(addProposalChange).not.toHaveBeenCalled();
  });

  it("auto-rejects a confirm naming an undefined connector", async () => {
    getClaim.mockResolvedValueOnce(CLAIM);
    const x = fakeExecutor(
      [{ iri: "b:kind/team" }], // lookupDefined(kind) -> found
      [], // lookupDefined(predicate) -> not found
    );
    const result = await actOnClaim(x, "s1", "c1", { action: "confirm" });
    expect(result?.status).toBe("rejected");
    expect(result?.note).toContain("owns");
    expect(addProposalChange).not.toHaveBeenCalled();
  });

  it("returns null when the session has vanished after the ontology checks pass", async () => {
    getClaim.mockResolvedValueOnce(CLAIM);
    getSessionMeta.mockResolvedValueOnce(null);
    const x = fakeExecutor([{ iri: "b:kind/team" }], [{ iri: "b:conn/owns" }]);
    expect(await actOnClaim(x, "s1", "c1", { action: "confirm" })).toBeNull();
  });

  it("confirms, mints a subject IRI and a literal object, reusing the session's proposal", async () => {
    getClaim.mockResolvedValueOnce(CLAIM);
    getSessionMeta.mockResolvedValueOnce(SESSION); // proposalId already set
    renderClaimSentence.mockResolvedValueOnce("The kitchen owns Recipes.");
    addProposalChange.mockResolvedValueOnce({ id: "pc1" });
    const x = fakeExecutor(
      [{ iri: "b:kind/team" }], // lookupDefined(kind)
      [{ iri: "b:conn/owns" }], // lookupDefined(predicate)
      [], // lookupByLabel(subject) -> not found, minted
      [], // lookupByLabel(object) -> not found, literal
      [{ id: "pc-1" }], // SELECT id FROM proposal_change
    );

    const result = await actOnClaim(x, "s1", "c1", { action: "confirm" });

    expect(result).toEqual({
      id: "c1",
      status: "confirmed",
      sentence: "The kitchen owns Recipes.",
    });
    expect(setSessionProposal).not.toHaveBeenCalled(); // proposal already existed
    expect(addProposalChange).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({
        entity: "Kitchen",
        kind: "Team",
        tag: "ADD",
        triples: [
          {
            op: "add",
            s: expect.stringContaining("kitchen") as unknown as string,
            p: "b:conn/owns",
            o: { type: "literal", value: "Recipes" },
          },
        ],
      }),
      x,
    );
    expect(confirmClaimRow).toHaveBeenCalledWith(x, "c1", "pc-1");
  });

  it("confirms against an existing object entity and mints a fresh proposal when the session has none yet", async () => {
    getClaim.mockResolvedValueOnce(CLAIM);
    getSessionMeta.mockResolvedValueOnce({ ...SESSION, proposalId: null });
    renderClaimSentence.mockResolvedValueOnce("The kitchen owns Recipes.");
    addProposalChange.mockResolvedValueOnce({ id: "pc1" });
    internTerm.mockResolvedValueOnce("g-branch-1");
    const x = fakeExecutor(
      [{ iri: "b:kind/team" }], // lookupDefined(kind)
      [{ iri: "b:conn/owns" }], // lookupDefined(predicate)
      [{ iri: "b:team/kitchen" }], // lookupByLabel(subject) -> found
      [{ iri: "b:task/recipes" }], // lookupByLabel(object) -> found
      [], // ensureProposal's INSERT INTO proposal
      [{ id: "pc-2" }], // SELECT id FROM proposal_change
    );

    const result = await actOnClaim(x, "s1", "c1", { action: "confirm" });

    expect(result?.status).toBe("confirmed");
    expect(setSessionProposal).toHaveBeenCalledWith(x, "s1", expect.any(String));
    expect(addProposalChange).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        triples: [
          {
            op: "add",
            s: "b:team/kitchen",
            p: "b:conn/owns",
            o: { type: "iri", value: "b:task/recipes" },
          },
        ],
      }),
      x,
    );
  });
});
