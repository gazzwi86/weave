// @vitest-environment node
/**
 * DB-free unit tests for `importRdf` (axioms-and-reasoner.md §19.11, Phase 8 task 1
 * named tests). `openProposal`/`addProposalChange` are mocked — the DB-gated
 * proposal-staging grammar is already covered by proposals-stage.test.ts and
 * roundtrip.test.ts; what THIS module owns is parsing, root-partitioning,
 * skolemisation and chunking, which is what these tests exercise through the
 * mocks' recorded calls.
 */
import { describe, expect, it, vi } from "vitest";

import type { Proposal, NewChange } from "../schemas/proposals";
import type { Triple } from "../db/quads";
import type { Term } from "../db/terms";
import { serializeTurtle } from "../export/turtle";

const openProposalMock = vi.fn<(...args: unknown[]) => Promise<Proposal>>();
const addProposalChangeMock = vi.fn<(...args: unknown[]) => Promise<null>>();

vi.mock("../mcp/open-proposal", () => ({
  openProposal: (...args: unknown[]) => openProposalMock(...args),
}));
vi.mock("../store/proposals", () => ({
  addProposalChange: (...args: unknown[]) => addProposalChangeMock(...args),
}));

const { importRdf, ImportError } = await import("./rdf");

const FAKE_X = {} as Parameters<typeof importRdf>[0];

function proposal(id: string): Proposal {
  return {
    id,
    name: "Import",
    status: "draft",
    owner: "Ada",
    opened: "today",
    intent: "test",
    approvals: 0,
    changes: [],
    conflicts: [],
  };
}

function stagedChanges(): NewChange[] {
  return addProposalChangeMock.mock.calls.map((c) => c[1] as NewChange);
}

async function runImport(filename: string, text: string, id = "p1") {
  openProposalMock.mockReset();
  addProposalChangeMock.mockReset();
  openProposalMock.mockResolvedValue(proposal(id));
  addProposalChangeMock.mockResolvedValue(null);
  return importRdf(FAKE_X, { filename, text, author: "Ada" });
}

describe("importRdf", () => {
  it("stages every parsed triple through one proposal and writes no graph", async () => {
    const ttl = `
      @prefix weave: <https://weave.io/ontology/> .
      <urn:x:a> weave:label "Alpha" .
      <urn:x:a> weave:label "Beta" .
      <urn:x:b> weave:label "Gamma" .
    `;
    const result = await runImport("doc.ttl", ttl);
    expect(openProposalMock).toHaveBeenCalledTimes(1);
    expect(result.proposalId).toBe("p1");
    expect(result.staged).toBe(3);
    const staged = stagedChanges().flatMap((c) => c.triples ?? []);
    expect(staged).toHaveLength(3);
    expect(staged.every((t) => t.op === "add")).toBe(true);
  });

  it("skolemises blank nodes deterministically across two imports", async () => {
    const ttl = `
      @prefix weave: <https://weave.io/ontology/> .
      <urn:x:shape> weave:property [ weave:path <urn:x:knows> ] .
    `;
    const irisOf = (): string[] =>
      stagedChanges()
        .flatMap((c) => c.triples ?? [])
        .flatMap((t) => [t.s, t.o.type === "iri" ? t.o.value : null])
        .filter((v): v is string => v !== null)
        .sort((a, b) => a.localeCompare(b));

    const first = await runImport("shape.ttl", ttl);
    const firstIris = irisOf();
    const second = await runImport("shape.ttl", ttl);
    const secondIris = irisOf();

    expect(first.skolemised).toBe(1);
    expect(second.skolemised).toBe(1);
    expect(secondIris).toEqual(firstIris);
    expect(firstIris).toContain("urn:x:shape/property");
  });

  it("chunks into changes of at most 200 triples", async () => {
    const lines = Array.from(
      { length: 450 },
      (_, i) => `<urn:x:s> <urn:x:p${String(i)}> "v${String(i)}" .`,
    ).join("\n");
    const result = await runImport("big.ttl", lines);
    expect(result.staged).toBe(450);
    expect(result.changes).toBe(3);
    expect(addProposalChangeMock).toHaveBeenCalledTimes(3);
    for (const change of stagedChanges()) {
      expect((change.triples ?? []).length).toBeLessThanOrEqual(200);
    }
  });

  it("refuses an unknown extension by name", async () => {
    openProposalMock.mockReset();
    addProposalChangeMock.mockReset();
    await expect(
      importRdf(FAKE_X, { filename: "weird.xyz", text: "irrelevant", author: "Ada" }),
    ).rejects.toThrow(ImportError);
    await expect(
      importRdf(FAKE_X, { filename: "weird.xyz", text: "irrelevant", author: "Ada" }),
    ).rejects.toThrow(/weird\.xyz/);
    expect(openProposalMock).not.toHaveBeenCalled();
  });

  it("round-trips a serialized graph as an equal term set", async () => {
    const iri = (v: string): Term => ({ kind: "iri", value: v });
    const lit = (v: string): Term => ({ kind: "literal", value: v });
    const fixture: Triple[] = [
      {
        s: iri("https://weave.io/ontology/Espresso"),
        p: iri("https://weave.io/ontology/hasComponent"),
        o: iri("https://weave.io/ontology/Boiler"),
      },
      {
        s: iri("https://weave.io/ontology/Espresso"),
        p: iri("http://www.w3.org/2000/01/rdf-schema#label"),
        o: lit("Espresso machine"),
      },
    ];
    const turtle = serializeTurtle(fixture);
    const result = await runImport("export.ttl", turtle);
    expect(result.staged).toBe(fixture.length);
    const staged = stagedChanges()
      .flatMap((c) => c.triples ?? [])
      .map((t) => `${t.s} ${t.p} ${t.o.type}:${t.o.value}`)
      .sort((a, b) => a.localeCompare(b));
    const expected = fixture
      .map(
        (t) =>
          `${t.s.value} ${t.p.value} ${t.o.kind === "literal" ? "literal" : "iri"}:${t.o.value}`,
      )
      .sort((a, b) => a.localeCompare(b));
    expect(staged).toEqual(expected);
  });
});
