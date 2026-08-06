// @vitest-environment node
/**
 * `scoreCandidate` (CRAP 42.0, CC 6) and `runIngestExtraction` (CRAP 20.0) with a
 * fake Executor: no DATABASE_URL, so these count in the no-DB quality gate the
 * DB-gated scenarios in extract.test.ts cannot reach. Every store function is
 * mocked (same pattern as src/lib/mcp/tools.test.ts); `withTransaction` is
 * mocked to hand the fake Executor straight to the callback instead of opening
 * a real pool connection.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Executor } from "@/lib/db/pool";

const findIngestDocument = vi.hoisted(() => vi.fn());
const openIngestProposal = vi.hoisted(() => vi.fn());
const rejectedClaimsForDocument = vi.hoisted(() => vi.fn());
const setIngestProposal = vi.hoisted(() => vi.fn());
const setIngestStatus = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/ingest", () => ({
  findIngestDocument,
  openIngestProposal,
  rejectedClaimsForDocument,
  setIngestProposal,
  setIngestStatus,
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

// jobPrincipal never resolves to null (falls back to the system principal) —
// mocking it that way would make modelTools refuse every tool call for lack
// of a caller identity, which is exactly what the second test below checks
// does NOT happen.
const jobPrincipal = vi.hoisted(() =>
  vi.fn(() =>
    Promise.resolve({
      userId: "system",
      role: "reader",
      tokenId: "system",
      label: "weave-system",
    }),
  ),
);
vi.mock("@/lib/jobs/principal", () => ({ jobPrincipal }));

const projectWrite = vi.hoisted(() => vi.fn());
vi.mock("@/lib/sparql/sync", () => ({ projectWrite }));

const withTransaction = vi.hoisted(() =>
  vi.fn((fn: (tx: unknown) => Promise<unknown>) => fn({})),
);
// `getPool` is the executor the model's graph tools (and the principal lookup that
// precedes them) run on. Faked to answer no rows, so a job with no DATABASE_URL
// still reaches the model call: the tool then reports "not found", which is a real
// answer, not a refusal — see the tool-wiring cases at the bottom of this file.
const poolQuery = vi.hoisted(() => vi.fn(() => Promise.resolve({ rows: [] })));
vi.mock("@/lib/db/pool", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/pool")>()),
  withTransaction,
  getPool: () => ({ query: poolQuery }),
}));

const { runIngestExtraction } = await import("./extract");

/** Fake Executor whose `query` returns each queued row set in call order. */
function fakeExecutor(...rowSets: unknown[][]): Executor {
  const query = vi.fn();
  for (const rows of rowSets) {
    query.mockResolvedValueOnce({ rows });
  }
  return { query };
}

const BASE_DOC = {
  id: "d1",
  filename: "notes.md",
  format: "md",
  status: "pending",
  created_by: "Ilse Beek",
};

describe("runIngestExtraction", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("fails with no proposal when the document has no extractable text", async () => {
    findIngestDocument.mockResolvedValueOnce({ ...BASE_DOC, doc_text: null });

    await runIngestExtraction("d1");

    expect(setIngestStatus).toHaveBeenCalledWith(
      "d1",
      "failed",
      "No extractable text for this document.",
    );
    expect(complete).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("does nothing when the document has vanished", async () => {
    findIngestDocument.mockResolvedValueOnce(null);

    await runIngestExtraction("gone");

    expect(setIngestStatus).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("fails cleanly when the model returns unparseable JSON", async () => {
    findIngestDocument.mockResolvedValueOnce({
      ...BASE_DOC,
      doc_text: "Ana leads the morning shift.",
    });
    ontologySummary.mockResolvedValueOnce("(summary)");
    rejectedClaimsForDocument.mockResolvedValueOnce([]);
    renderPrompt.mockResolvedValueOnce({
      text: "prompt",
      // `tools: []` is what the real `PromptMeta` schema produces for a prompt that
      // declares none — `modelTools` has no default set to fall back on.
      meta: { model: "m", tools: [] },
    });
    complete.mockResolvedValueOnce("not json at all");

    await runIngestExtraction("d1");

    expect(setIngestStatus).toHaveBeenCalledWith("d1", "failed", expect.any(String));
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("auto-rejects a candidate naming a kind the ontology does not define, no quads written", async () => {
    findIngestDocument.mockResolvedValueOnce({
      ...BASE_DOC,
      doc_text: "The Vantablack roaster runs nightly.",
    });
    ontologySummary.mockResolvedValueOnce("(summary)");
    rejectedClaimsForDocument.mockResolvedValueOnce([]);
    renderPrompt.mockResolvedValueOnce({
      text: "prompt",
      // `tools: []` is what the real `PromptMeta` schema produces for a prompt that
      // declares none — `modelTools` has no default set to fall back on.
      meta: { model: "m", tools: [] },
    });
    complete.mockResolvedValueOnce(
      JSON.stringify({
        candidates: [
          {
            subject: "Vantablack roaster",
            predicate: "runs",
            object: "nightly",
            kind: "NoSuchKind",
            quote: "The Vantablack roaster runs nightly.",
            confidence: 0.7,
            unknown_type: "NoSuchKind",
          },
        ],
      }),
    );
    openIngestProposal.mockResolvedValueOnce("p1");
    const tx = fakeExecutor();
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(tx),
    );

    await runIngestExtraction("d1");

    expect(addProposalChange).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({
        status: "rejected",
        reviewNote: expect.stringContaining("does not define") as unknown as string,
      }),
      tx,
    );
    expect(setIngestProposal).toHaveBeenCalledWith("d1", "p1", tx);
    expect(setIngestStatus).toHaveBeenCalledWith("d1", "done", null);
    expect(projectWrite).toHaveBeenCalled();
  });

  it("auto-rejects a candidate whose quote is not verbatim in the source text", async () => {
    findIngestDocument.mockResolvedValueOnce({
      ...BASE_DOC,
      doc_text: "Ana leads the morning shift.",
    });
    ontologySummary.mockResolvedValueOnce("(summary)");
    rejectedClaimsForDocument.mockResolvedValueOnce([]);
    renderPrompt.mockResolvedValueOnce({
      text: "prompt",
      // `tools: []` is what the real `PromptMeta` schema produces for a prompt that
      // declares none — `modelTools` has no default set to fall back on.
      meta: { model: "m", tools: [] },
    });
    complete.mockResolvedValueOnce(
      JSON.stringify({
        candidates: [
          {
            subject: "Ana",
            predicate: "leads",
            object: "the evening shift",
            kind: "Actor",
            quote: "Ana leads the evening shift.", // not in the source
            confidence: 0.6,
          },
        ],
      }),
    );
    openIngestProposal.mockResolvedValueOnce("p2");
    const tx = fakeExecutor();
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(tx),
    );

    await runIngestExtraction("d1");

    expect(addProposalChange).toHaveBeenCalledWith(
      "p2",
      expect.objectContaining({
        status: "rejected",
        reviewNote: expect.stringContaining("fabricated") as unknown as string,
      }),
      tx,
    );
  });

  it("auto-rejects a candidate naming an undefined connector", async () => {
    findIngestDocument.mockResolvedValueOnce({
      ...BASE_DOC,
      doc_text: "The kitchen owns recipes.",
    });
    ontologySummary.mockResolvedValueOnce("(summary)");
    rejectedClaimsForDocument.mockResolvedValueOnce([]);
    renderPrompt.mockResolvedValueOnce({
      text: "prompt",
      // `tools: []` is what the real `PromptMeta` schema produces for a prompt that
      // declares none — `modelTools` has no default set to fall back on.
      meta: { model: "m", tools: [] },
    });
    complete.mockResolvedValueOnce(
      JSON.stringify({
        candidates: [
          {
            subject: "Kitchen",
            predicate: "owns",
            object: "recipes",
            kind: "Team",
            quote: "The kitchen owns recipes.",
            confidence: 0.8,
          },
        ],
      }),
    );
    openIngestProposal.mockResolvedValueOnce("p3");
    // scoreCandidate: lookupDefined(kind) found, lookupDefined(predicate) not found
    const tx = fakeExecutor([{ iri: "b:kind/team" }], []);
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(tx),
    );

    await runIngestExtraction("d1");

    expect(addProposalChange).toHaveBeenCalledWith(
      "p3",
      expect.objectContaining({
        status: "rejected",
        reviewNote: expect.stringContaining("owns") as unknown as string,
      }),
      tx,
    );
  });

  it("stages a fully-resolved candidate as pending, minting a new subject and a literal object", async () => {
    findIngestDocument.mockResolvedValueOnce({
      ...BASE_DOC,
      doc_text: "The kitchen owns recipes.",
    });
    ontologySummary.mockResolvedValueOnce("(summary)");
    rejectedClaimsForDocument.mockResolvedValueOnce([]);
    renderPrompt.mockResolvedValueOnce({
      text: "prompt",
      // `tools: []` is what the real `PromptMeta` schema produces for a prompt that
      // declares none — `modelTools` has no default set to fall back on.
      meta: { model: "m", tools: [] },
    });
    complete.mockResolvedValueOnce(
      JSON.stringify({
        candidates: [
          {
            subject: "Kitchen",
            predicate: "owns",
            object: "recipes",
            kind: "Team",
            quote: "The kitchen owns recipes.",
            confidence: 0.8,
          },
        ],
      }),
    );
    openIngestProposal.mockResolvedValueOnce("p4");
    renderClaimSentence.mockResolvedValueOnce("The kitchen owns recipes.");
    const tx = fakeExecutor(
      [{ iri: "b:kind/team" }], // lookupDefined(kind)
      [{ iri: "b:conn/owns" }], // lookupDefined(predicate)
      [], // lookupByLabel(subject) -> not found, minted
      [], // lookupByLabel(object) -> not found, literal
    );
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(tx),
    );

    await runIngestExtraction("d1");

    expect(addProposalChange).toHaveBeenCalledWith(
      "p4",
      expect.objectContaining({
        status: "pending",
        note: "The kitchen owns recipes.",
        triples: [
          {
            op: "add",
            s: expect.stringContaining("kitchen") as unknown as string,
            p: "b:conn/owns",
            o: { type: "literal", value: "recipes" },
          },
        ],
      }),
      tx,
    );
    expect(setIngestStatus).toHaveBeenCalledWith("d1", "done", null);
  });

  /** Reaches the model call with nothing else to do: no candidates to score. */
  const runToTheModelCall = async (): Promise<void> => {
    findIngestDocument.mockResolvedValueOnce({
      ...BASE_DOC,
      doc_text: "Ana leads the morning shift.",
    });
    ontologySummary.mockResolvedValueOnce("(summary)");
    rejectedClaimsForDocument.mockResolvedValueOnce([]);
    renderPrompt.mockResolvedValueOnce({
      text: "prompt",
      // The real loader validates these names against the registry; here they only
      // have to reach modelTools, which is what this asserts.
      meta: { tier: "fast", tools: ["search", "get_entity"] },
    });
    await runIngestExtraction("d1");
  };

  it("hands the model the tools its own prompt asset declares", async () => {
    complete.mockResolvedValueOnce(JSON.stringify({ candidates: [] }));
    await runToTheModelCall();
    const opts = complete.mock.calls[0]?.[3] as { tools: Record<string, unknown> };
    expect(Object.keys(opts.tools)).toEqual(["search", "get_entity"]);
  });

  it("runs a lookup the model actually makes, rather than refusing it for lack of identity", async () => {
    // Local 14B models make ~zero tool calls through this path (ai/complete.ts's
    // own note), so being the model is the only way to prove the wiring. The
    // assertion is what is NOT returned: a null principal would have answered
    // "this tool needs a caller identity" instead of a real not-found.
    const search = vi
      .spyOn(await import("@/lib/mcp/store"), "search")
      .mockResolvedValue([]);
    let observed = "";
    complete.mockImplementationOnce(
      async (_tier: string, _prompt: string, _x: unknown, opts: unknown) => {
        const { tools } = opts as {
          tools: Record<string, { execute: (a: unknown) => Promise<string> }>;
        };
        observed = await tools.search.execute({ query: "Ana" });
        return JSON.stringify({ candidates: [] });
      },
    );
    await runToTheModelCall();
    expect(search).toHaveBeenCalledWith("Ana", expect.anything());
    expect(observed).toBe("[]");
    search.mockRestore();
  });
});
