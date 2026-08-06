// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DerivationRunDetail } from "./store";

const excludeFacts = vi.hoisted(() => vi.fn());
const getRunWithFacts = vi.hoisted(() => vi.fn());
vi.mock("./store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./store")>()),
  excludeFacts,
  getRunWithFacts,
}));

const createProposal = vi.hoisted(() => vi.fn());
const addProposalChange = vi.hoisted(() => vi.fn());
vi.mock("../store/proposals", () => ({ createProposal, addProposalChange }));

const recordActivity = vi.hoisted(() => vi.fn());
vi.mock("../store/provenance", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../store/provenance")>()),
  recordActivity,
}));

const withTransaction = vi.hoisted(() => vi.fn());
vi.mock("../db/pool", () => ({ getPool: () => ({}), withTransaction }));

import { applyRun, humanizeAxiomIri, toStagedTriple } from "./apply";

const x = { query: vi.fn().mockResolvedValue({ rows: [] }) } as never;

const fact = (
  seq: number,
  axiomIri: string,
  s: string,
  status: "pending" | "excluded" | "applied" = "pending",
): DerivationRunDetail["facts"][number] => ({
  runId: "run-1",
  seq,
  axiomIri,
  iteration: 1,
  s,
  p: "urn:weave:p",
  o: "urn:weave:o",
  oKind: "NamedNode",
  oDatatype: "",
  oLang: "",
  premises: {},
  status,
  bodyHash: null,
});

const run = (facts: DerivationRunDetail["facts"]): DerivationRunDetail => ({
  id: "run-1",
  graph: "urn:weave:graph:main",
  status: "done",
  requestedBy: "Gareth Williams",
  startedAt: "2026-08-04T00:00:00Z",
  finishedAt: "2026-08-04T00:01:00Z",
  iterations: 1,
  derived: facts.length,
  detail: null,
  facts,
});

describe("applyRun", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // The four term shapes and the IRI-shortening path are branches nothing else
  // reaches: every other test in this file goes through the database and stops
  // at the happy shape. A wrong datatype here silently changes what a derived
  // fact means once it is staged.
  it("stages an iri object as an iri term", () => {
    expect(
      toStagedTriple({
        s: "urn:a",
        p: "urn:p",
        o: "urn:b",
        oKind: "NamedNode",
        oDatatype: "",
        oLang: "",
      } as never).o,
    ).toEqual({ type: "iri", value: "urn:b", datatype: undefined, lang: undefined });
  });

  it("keeps a literal's datatype and drops the empty sentinel", () => {
    const withType = toStagedTriple({
      s: "urn:a",
      p: "urn:p",
      o: "2",
      oKind: "Literal",
      oDatatype: "http://www.w3.org/2001/XMLSchema#integer",
      oLang: "",
    } as never).o;
    expect(withType).toMatchObject({
      type: "literal",
      datatype: "http://www.w3.org/2001/XMLSchema#integer",
      lang: undefined,
    });
  });

  it("keeps a language tag", () => {
    expect(
      toStagedTriple({
        s: "urn:a",
        p: "urn:p",
        o: "bonjour",
        oKind: "Literal",
        oDatatype: "",
        oLang: "fr",
      } as never).o,
    ).toMatchObject({ type: "literal", lang: "fr", datatype: undefined });
  });

  it("shortens an axiom iri to its local name, and leaves a bare one alone", () => {
    expect(humanizeAxiomIri("https://example.org/axiom/OwnerShape")).toBe("OwnerShape");
    expect(humanizeAxiomIri("OwnerShape")).toBe("OwnerShape");
  });

  it("returns null for an unknown run", async () => {
    getRunWithFacts.mockResolvedValueOnce(null);
    expect(await applyRun("nope", "actor", undefined, x)).toBeNull();
  });

  it("stages one proposal change per distinct axiom, marks facts applied, and records provenance", async () => {
    const facts = [
      fact(0, "urn:weave:axiom:a", "urn:weave:s1"),
      fact(1, "urn:weave:axiom:a", "urn:weave:s2"),
      fact(2, "urn:weave:axiom:b", "urn:weave:s3"),
    ];
    getRunWithFacts.mockResolvedValue(run(facts));
    createProposal.mockResolvedValueOnce({ id: "prop-1" });

    const result = await applyRun("run-1", "actor", undefined, x);

    expect(result).toEqual({ proposalId: "prop-1", applied: 3, excluded: 0 });
    expect(excludeFacts).not.toHaveBeenCalled();
    expect(addProposalChange).toHaveBeenCalledTimes(2);
    // ONE ADD change per axiom, never the frozen tag "INFER" (warning 1) —
    // ChangeTagSchema stays ADD | MOD | DEL | PAGE.
    for (const call of addProposalChange.mock.calls as [string, { tag: string }][]) {
      expect(call[1].tag).toBe("ADD");
    }
    // `used`/`generated` are minted IRIs (urn:weave:derivation-run:…,
    // urn:weave:branch:…), not bare ids — `recordActivity`'s projection drops
    // anything that is not an absolute IRI (provenance.ts), so a bare id here would
    // silently vanish from the exported prov graph instead of linking the run.
    expect(recordActivity).toHaveBeenCalledWith(
      x,
      expect.objectContaining({
        actorId: "actor",
        activity: "edit",
        target: "urn:weave:branch:prop-1",
        used: [
          "urn:weave:derivation-run:run-1",
          "urn:weave:axiom:a",
          "urn:weave:axiom:b",
        ],
        generated: ["urn:weave:branch:prop-1"],
      }),
    );
  });

  it("stamps every applied fact's subject with prov:wasDerivedFrom its axiom and its run", async () => {
    const facts = [
      fact(0, "urn:weave:axiom:a", "urn:weave:s1"),
      fact(1, "urn:weave:axiom:a", "urn:weave:s1"), // same subject, same axiom — no duplicate stamp
      fact(2, "urn:weave:axiom:b", "urn:weave:s2"),
    ];
    getRunWithFacts.mockResolvedValue(run(facts));
    createProposal.mockResolvedValueOnce({ id: "prop-1" });

    await applyRun("run-1", "actor", undefined, x);

    const PROV = "http://www.w3.org/ns/prov#";
    const calls = addProposalChange.mock.calls as [
      string,
      {
        triples: {
          op: string;
          s: string;
          p: string;
          o: { type: string; value: string };
        }[];
      },
    ][];
    const axiomA = calls.find((c) =>
      c[1].triples.some(
        (t) => t.p === `${PROV}wasDerivedFrom` && t.o.value === "urn:weave:axiom:a",
      ),
    )?.[1].triples;
    expect(axiomA).toBeDefined();
    // Exactly one stamp pair for urn:weave:s1 (deduped across its two facts).
    expect(
      axiomA?.filter((t) => t.p === `${PROV}wasDerivedFrom` && t.s === "urn:weave:s1"),
    ).toEqual([
      {
        op: "add",
        s: "urn:weave:s1",
        p: `${PROV}wasDerivedFrom`,
        o: { type: "iri", value: "urn:weave:axiom:a" },
      },
      {
        op: "add",
        s: "urn:weave:s1",
        p: `${PROV}wasDerivedFrom`,
        o: { type: "iri", value: "urn:weave:derivation-run:run-1" },
      },
    ]);
    const axiomB = calls.find((c) =>
      c[1].triples.some(
        (t) => t.p === `${PROV}wasDerivedFrom` && t.o.value === "urn:weave:axiom:b",
      ),
    )?.[1].triples;
    expect(
      axiomB?.some(
        (t) =>
          t.s === "urn:weave:s2" &&
          t.p === `${PROV}wasDerivedFrom` &&
          t.o.value === "urn:weave:axiom:b",
      ),
    ).toBe(true);
  });

  it("excludes the given seqs before staging, and they are not applied", async () => {
    getRunWithFacts
      .mockResolvedValueOnce(run([fact(0, "urn:weave:axiom:a", "urn:weave:s1")]))
      .mockResolvedValueOnce(
        run([fact(0, "urn:weave:axiom:a", "urn:weave:s1", "excluded")]),
      );
    excludeFacts.mockResolvedValueOnce(1);

    const result = await applyRun("run-1", "actor", [0], x);

    expect(excludeFacts).toHaveBeenCalledWith(
      "run-1",
      [0],
      "actor",
      "excluded before apply",
      x,
    );
    expect(result).toEqual({ proposalId: "", applied: 0, excluded: 1 });
    expect(createProposal).not.toHaveBeenCalled();
  });

  it("throws rather than stage a blank-node object", async () => {
    const bnodeFact = {
      ...fact(0, "urn:weave:axiom:a", "urn:weave:s1"),
      oKind: "BlankNode",
    };
    getRunWithFacts.mockResolvedValue(run([bnodeFact]));
    createProposal.mockResolvedValueOnce({ id: "prop-2" });
    await expect(applyRun("run-1", "actor", undefined, x)).rejects.toThrow(/blank-node/);
  });

  // The proposal, its per-axiom changes, the derived_fact status update and the PROV
  // row were four independent writes when the route called applyRun with no executor
  // (it defaulted to `getPool()`, a plain connection, not a transaction). A caller
  // that already has one (MCP's tool context) composes into it; a caller with none
  // gets exactly one transaction wrapping the whole batch — same split as
  // `setMemberRole`/`createProposal` already use elsewhere in this codebase.
  describe("transaction ownership", () => {
    it("uses the caller's executor directly when one is supplied, opening no transaction", async () => {
      getRunWithFacts.mockResolvedValue(
        run([fact(0, "urn:weave:axiom:a", "urn:weave:s1")]),
      );
      createProposal.mockResolvedValueOnce({ id: "prop-1" });

      await applyRun("run-1", "actor", undefined, x);

      expect(withTransaction).not.toHaveBeenCalled();
      expect(recordActivity).toHaveBeenCalledWith(x, expect.anything());
    });

    it("opens exactly one transaction and runs every write against it when no executor is given", async () => {
      getRunWithFacts.mockResolvedValue(
        run([fact(0, "urn:weave:axiom:a", "urn:weave:s1")]),
      );
      createProposal.mockResolvedValueOnce({ id: "prop-1" });
      const tx = { query: vi.fn().mockResolvedValue({ rows: [] }) };
      withTransaction.mockImplementationOnce((fn: (tx: unknown) => Promise<unknown>) =>
        fn(tx),
      );

      const result = await applyRun("run-1", "actor");

      expect(withTransaction).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ proposalId: "prop-1", applied: 1, excluded: 0 });
      expect(createProposal).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        "actor",
        tx,
      );
      expect(addProposalChange).toHaveBeenCalledWith("prop-1", expect.anything(), tx);
      expect(recordActivity).toHaveBeenCalledWith(tx, expect.anything());
      // The status update runs on the same tx, not on some other executor.
      expect(tx.query).toHaveBeenCalledWith(
        expect.stringContaining("UPDATE derived_fact"),
        expect.anything(),
      );
    });
  });
});
