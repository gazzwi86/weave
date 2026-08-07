// @vitest-environment node
/**
 * Protocol-level tests: a real SDK `Client` talking to `buildMcpServer` over
 * `InMemoryTransport.createLinkedPair()` (no HTTP, no DB) — the coordinator's
 * binding decision. Store-touching modules are mocked the way route unit tests
 * mock `@/lib/ai/keys` &c.; the `Executor` passed to `buildMcpServer` is never
 * actually queried because every mocked function ignores it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import type { Executor } from "../db/pool";

const addProposalChange = vi.hoisted(() => vi.fn());
const findProposal = vi.hoisted(() => vi.fn());
const mergeProposal = vi.hoisted(() => vi.fn());
const wikiPage = vi.hoisted(() => vi.fn());
const operationPolicy = vi.hoisted(() => vi.fn());
const findTerm = vi.hoisted(() => vi.fn());
const entityIrisFor = vi.hoisted(() => vi.fn());
const bindCode = vi.hoisted(() => vi.fn());
const provenanceForAxiom = vi.hoisted(() => vi.fn());
vi.mock("../store", () => ({
  addProposalChange,
  findProposal,
  mergeProposal,
  wikiPage,
  operationPolicy,
  findTerm,
  entityIrisFor,
  bindCode,
  provenanceForAxiom,
}));

const search = vi.hoisted(() => vi.fn());
const getEntityByIri = vi.hoisted(() => vi.fn());
const neighborhood = vi.hoisted(() => vi.fn());
vi.mock("./store", () => ({ search, getEntityByIri, neighborhood }));

const openProposal = vi.hoisted(() => vi.fn());
vi.mock("./open-proposal", () => ({ openProposal }));

/*
 * `propose_mutations` is ontology-bounded like ingest: a kind the ontology does
 * not define is refused rather than staged. These tests run against fakes with no
 * quads, so the lookup is mocked; `lookupDefinedMock` returning null is how a case
 * exercises the refusal.
 */
const lookupDefinedMock = vi.fn(() =>
  Promise.resolve("https://weave.io/ontology/kind/system"),
);
vi.mock("../store/resolve", () => ({
  lookupDefined: (...args: unknown[]) => lookupDefinedMock(...(args as [])),
}));

const getUserName = vi.hoisted(() => vi.fn((id: string) => `Name for ${id}`));
vi.mock("./tokens", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./tokens")>();
  return { ...actual, getUserName };
});

const checkQuery = vi.hoisted(() => vi.fn());
const guardedQuery = vi.hoisted(() => vi.fn());
vi.mock("../sparql/guarded", () => ({ checkQuery, guardedQuery }));

const getReport = vi.hoisted(() => vi.fn());
const invalidate = vi.hoisted(() => vi.fn());
const validateGraph = vi.hoisted(() => vi.fn());
const loadPolicyStore = vi.hoisted(() => vi.fn());
const parseShapes = vi.hoisted(() => vi.fn(() => [] as unknown[]));
vi.mock("../shacl", () => ({
  getReport,
  invalidate,
  validateGraph,
  loadPolicyStore,
  parseShapes,
}));

const matchMock = vi.hoisted(() => vi.fn(() => [] as unknown[]));
vi.mock("../sparql/store", () => ({ getStore: () => ({ match: matchMock }) }));

const loadDeltaView = vi.hoisted(() => vi.fn());
vi.mock("../sparql/branch", () => ({ loadDeltaView }));

const blockingViolations = vi.hoisted(() => vi.fn(() => [] as unknown[]));
const touchedNodes = vi.hoisted(() => vi.fn(() => new Set<string>()));
vi.mock("../store/merge", () => ({ blockingViolations, touchedNodes }));

const runFixpoint = vi.hoisted(() =>
  vi.fn(() => ({ status: "fixed", iterations: 1, fired: [] as unknown[] })),
);
vi.mock("../reason/fixpoint", () => ({ runFixpoint }));

const startDerivationRun = vi.hoisted(() => vi.fn());
vi.mock("../reason/run", () => ({ startDerivationRun }));

const listAxioms = vi.hoisted(() => vi.fn());
const loadRules = vi.hoisted(() => vi.fn());
const ruleBodies = vi.hoisted(() => vi.fn(() => new Map<string, string>()));
const latestDerivations = vi.hoisted(() => vi.fn(() => Promise.resolve([] as string[])));
const getAxiom = vi.hoisted(() => vi.fn());
const findLatestDerivedFact = vi.hoisted(() => vi.fn());
const getRunWithFacts = vi.hoisted(() => vi.fn());
vi.mock("../reason/store", () => ({
  listAxioms,
  loadRules,
  ruleBodies,
  latestDerivations,
  getAxiom,
  findLatestDerivedFact,
  getRunWithFacts,
}));

const proofTree = vi.hoisted(() => vi.fn());
vi.mock("../reason/justify", () => ({ proofTree }));

const renderProof = vi.hoisted(() => vi.fn());
vi.mock("../reason/proofView", () => ({ renderProof }));

const applyRun = vi.hoisted(() => vi.fn());
vi.mock("../reason/apply", () => ({ applyRun }));

const matchQuads = vi.hoisted(() => vi.fn());
vi.mock("../db/quads", () => ({ matchQuads }));

const loadGraph = vi.hoisted(() => vi.fn());
vi.mock("../store/graph", () => ({ loadGraph }));

const runQuestions = vi.hoisted(() => vi.fn());
vi.mock("../store/competency", () => ({ runQuestions }));

const { buildMcpServer } = await import("./tools");

const fakeExecutor = {} as Executor;

const READER = { userId: "u-reader", role: "reader", tokenId: "t1", label: "l" };
const CONTRIBUTOR = {
  userId: "u-contrib",
  role: "contributor",
  tokenId: "t2",
  label: "l",
};
const STEWARD = { userId: "u-steward", role: "steward", tokenId: "t3", label: "l" };

/**
 * A client over a server with EVERY tool body reachable, held-back ones included
 * (`extra: "all"`). This suite is the protocol test for the bodies, and the
 * bodies did not move when the published surface shrank. Which of them an
 * external agent actually sees is a separate question, pinned by the surface
 * tests at the top, which build a server with no promotion at all.
 */
async function connectedClient(principal: typeof READER, extra = "all") {
  vi.stubEnv("WEAVE_TOOLS_EXTRA", extra);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = buildMcpServer(principal, fakeExecutor);
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
  return client;
}

describe("MCP protocol surface (InMemoryTransport)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserName.mockImplementation((id: string) => `Name for ${id}`);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /**
   * THE CONTRACT. Eight tools, not twenty-one — a model choosing among twenty-one
   * descriptions over a forty-five-node graph mis-picks more often than it would
   * over eight, and eleven of the twenty-one had no declared caller anywhere.
   * The other thirteen bodies still live in `tools/registry.ts` and still have
   * tests; they are held behind `WEAVE_TOOLS_EXTRA` until something consumes them.
   * Change this list only by changing `PUBLISHED_TOOLS`, deliberately.
   */
  it("initializes and lists exactly the published tool set", async () => {
    const client = await connectedClient(READER, "");
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort((a, b) => a.localeCompare(b))).toEqual(
      [
        "search",
        "get_entity",
        "get_wiki_page",
        "neighborhood",
        "glossary_lookup",
        "sparql",
        "open_proposal",
        "propose_mutations",
      ].sort((a, b) => a.localeCompare(b)),
    );
  });

  it("does not publish a held-back tool, and says so by name when one is called", async () => {
    const client = await connectedClient(READER, "");
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const held of ["may_i", "impact_of", "bind_code", "compile_policy"]) {
      expect(names).not.toContain(held);
    }
    const called = await client.callTool({ name: "may_i", arguments: {} });
    expect(called.isError).toBe(true);
    expect((called.content as { text: string }[])[0].text).toContain("may_i");
  });

  it("publishes a held-back tool when WEAVE_TOOLS_EXTRA names it, and only that one", async () => {
    const client = await connectedClient(READER, "impact_of");
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toContain("impact_of");
    expect(names).not.toContain("may_i");
  });

  /**
   * A REFUSAL IS DATA. It used to be one prose sentence in an `isError` text
   * block, which an external agent can only regex. It now carries a `code` it
   * can branch on and a `retryable` flag that says whether the SAME call could
   * ever succeed — the difference between "ask for something else" and "wait".
   */
  it("a refusal carries a machine-readable code and a retryable flag", async () => {
    wikiPage.mockResolvedValueOnce(null);
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "get_wiki_page",
      arguments: { path: "nope" },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(JSON.parse(first.text)).toEqual({
      error: "No wiki page at 'nope'.",
      code: "not_found",
      retryable: false,
    });
  });

  it("a permission refusal codes as forbidden, not as a miss", async () => {
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "open_proposal",
      arguments: { title: "T", intent: "I" },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    const body = JSON.parse(first.text) as { code: string; retryable: boolean };
    expect(body.code).toBe("forbidden");
    expect(body.retryable).toBe(false);
  });

  it("happy path: a read tool (search)", async () => {
    search.mockResolvedValueOnce([
      { kind: "entity", iri: "bellbird:system/x", text: "hit", rank: 0.5 },
    ]);
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "search",
      arguments: { query: "espresso" },
    });
    expect(result.isError).not.toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("bellbird:system/x");
    expect(search).toHaveBeenCalledWith("espresso", fakeExecutor);
  });

  it("truncates an oversized result and says so, same marker the internal model path uses", async () => {
    search.mockResolvedValueOnce(
      Array.from({ length: 500 }, (_, i) => ({
        kind: "entity",
        iri: `bellbird:system/${String(i)}`,
        text: "x".repeat(100),
        rank: 0.5,
      })),
    );
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "search",
      arguments: { query: "espresso" },
    });
    expect(result.isError).not.toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("truncated");
    expect(first.text).not.toContain("bellbird:system/499");
  });

  it("happy path: a write tool (open_proposal) as a contributor", async () => {
    openProposal.mockResolvedValueOnce({ id: "p1", name: "Title", status: "open" });
    const client = await connectedClient(CONTRIBUTOR);
    const result = await client.callTool({
      name: "open_proposal",
      arguments: { title: "Title", intent: "Because" },
    });
    expect(result.isError).not.toBe(true);
    expect(openProposal).toHaveBeenCalledWith(
      "Title",
      "Because",
      "Name for u-contrib",
      fakeExecutor,
    );
  });

  it("a reader is refused open_proposal (graph:stage needs contributor+) and nothing is written", async () => {
    openProposal.mockClear();
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "open_proposal",
      arguments: { title: "Title", intent: "Because" },
    });
    expect(result.isError).toBe(true);
    expect(openProposal).not.toHaveBeenCalled();
  });

  it("unknown tool name errors (JSON-RPC method-not-found style)", async () => {
    const client = await connectedClient(READER);
    const result = await client.callTool({ name: "delete_everything", arguments: {} });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("not found");
  });

  it("schema-invalid arguments name the offending field", async () => {
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "neighborhood",
      arguments: { iri: "bellbird:x/y", hops: 99 },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("hops");
  });

  it("a guarded SPARQL refusal (SERVICE) surfaces as a clean tool error, not a crash", async () => {
    checkQuery.mockReturnValueOnce({ ok: false, detail: "SERVICE is blocked" });
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "sparql",
      arguments: { query: "SELECT * WHERE { SERVICE <x> { ?s ?p ?o } }" },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("SERVICE is blocked");
    expect(guardedQuery).not.toHaveBeenCalled();
  });

  it("there is no merge tool: agents stage, humans merge (decided 2026-07-30)", async () => {
    const client = await connectedClient(STEWARD);
    const result = await client.callTool({
      name: "merge_proposal",
      arguments: { proposalId: "p1" },
    });
    expect(result.isError).toBe(true);
    expect(mergeProposal).not.toHaveBeenCalled();
  });

  it("happy path: get_entity", async () => {
    getEntityByIri.mockResolvedValueOnce({ iri: "bellbird:system/x", label: "X" });
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "get_entity",
      arguments: { iri: "bellbird:system/x" },
    });
    expect(result.isError).not.toBe(true);
    expect(getEntityByIri).toHaveBeenCalledWith("bellbird:system/x", fakeExecutor);
  });

  it("get_entity refuses when the IRI resolves to nothing", async () => {
    getEntityByIri.mockResolvedValueOnce(null);
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "get_entity",
      arguments: { iri: "bellbird:system/nope" },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("No entity at");
  });

  it("happy path: get_wiki_page", async () => {
    wikiPage.mockResolvedValueOnce({ path: "brewing", markdown: "# Brewing" });
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "get_wiki_page",
      arguments: { path: "brewing" },
    });
    expect(result.isError).not.toBe(true);
    expect(wikiPage).toHaveBeenCalledWith("brewing", fakeExecutor);
  });

  it("get_wiki_page refuses when the page does not exist", async () => {
    wikiPage.mockResolvedValueOnce(null);
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "get_wiki_page",
      arguments: { path: "nope" },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("No wiki page at");
  });

  it("happy path: neighborhood", async () => {
    neighborhood.mockResolvedValueOnce({ nodes: [], edges: [] });
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "neighborhood",
      arguments: { iri: "bellbird:system/x", hops: 1, connector: "owns" },
    });
    expect(result.isError).not.toBe(true);
    expect(neighborhood).toHaveBeenCalledWith(
      "bellbird:system/x",
      1,
      "owns",
      fakeExecutor,
    );
  });

  it("neighborhood refuses when the origin IRI does not resolve", async () => {
    neighborhood.mockResolvedValueOnce(null);
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "neighborhood",
      arguments: { iri: "bellbird:system/nope", hops: 1 },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("No entity at");
  });

  it("answers operation_policy for a seeded task", async () => {
    operationPolicy.mockResolvedValueOnce({
      iri: "https://ont.bellbird.coffee/task/raise-purchase-order",
      label: "Raise purchase order",
      agentExecutable: false,
      humanOnly: true,
      reason: "Commits company money to a supplier",
      escalatesTo: "https://ont.bellbird.coffee/actor/founder-gm",
      escalatesToLabel: "Founder & GM",
      escalationWindow: "PT4H",
    });
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "operation_policy",
      arguments: { iri: "https://ont.bellbird.coffee/task/raise-purchase-order" },
    });
    expect(result.isError).not.toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("Commits company money to a supplier");
    expect(first.text).toContain("PT4H");
    expect(first.text).not.toContain("escalatesToLabel");
  });

  it("refuses operation_policy for an unknown iri", async () => {
    operationPolicy.mockResolvedValueOnce(null);
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "operation_policy",
      arguments: { iri: "https://ont.bellbird.coffee/task/nope" },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("No task at");
  });

  it("answers glossary_lookup with skos relations and described entities", async () => {
    findTerm.mockResolvedValueOnce({
      term: "active customer",
      definition: "A customer who ordered in the last 90 days.",
      aka: ["regular"],
      broader: "customer",
      narrower: [],
      related: [],
      entities: ["cust-1"],
      status: "published",
    });
    entityIrisFor.mockResolvedValueOnce(["https://ont.bellbird.coffee/customer/cust-1"]);
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "glossary_lookup",
      arguments: { term: "active customer" },
    });
    expect(result.isError).not.toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("active customer");
    expect(first.text).toContain("https://ont.bellbird.coffee/customer/cust-1");
    expect(entityIrisFor).toHaveBeenCalledWith(["cust-1"], fakeExecutor);
  });

  it("refuses glossary_lookup for an unknown term", async () => {
    findTerm.mockResolvedValueOnce(null);
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "glossary_lookup",
      arguments: { term: "nonexistent" },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("No glossary term");
    expect(entityIrisFor).not.toHaveBeenCalled();
  });

  it("bind_code prefers an exact path match over a suffix match", async () => {
    bindCode.mockResolvedValueOnce(["https://ont.bellbird.coffee/artefact/par-sheet"]);
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "bind_code",
      arguments: { path: "ops/kitchen/par-sheet.ts" },
    });
    expect(result.isError).not.toBe(true);
    expect(bindCode).toHaveBeenCalledWith("ops/kitchen/par-sheet.ts", fakeExecutor);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("https://ont.bellbird.coffee/artefact/par-sheet");
  });

  it("bind_code falls back to suffix match and returns every binding", async () => {
    bindCode.mockResolvedValueOnce([
      "https://ont.bellbird.coffee/artefact/par-sheet",
      "https://ont.bellbird.coffee/artefact/par-sheet-copy",
    ]);
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "bind_code",
      arguments: { path: "par-sheet.ts" },
    });
    expect(result.isError).not.toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("par-sheet");
    expect(first.text).toContain("par-sheet-copy");
  });

  it("happy path: sparql", async () => {
    checkQuery.mockReturnValueOnce({ ok: true, form: "SELECT" });
    guardedQuery.mockResolvedValueOnce({ rows: [] });
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "sparql",
      arguments: { query: "SELECT * WHERE { ?s ?p ?o }" },
    });
    expect(result.isError).not.toBe(true);
    expect(guardedQuery).toHaveBeenCalledWith("SELECT * WHERE { ?s ?p ?o }", "SELECT");
  });

  it("sparql surfaces a thrown query error as a clean refusal", async () => {
    checkQuery.mockReturnValueOnce({ ok: true, form: "SELECT" });
    guardedQuery.mockRejectedValueOnce(new Error("row cap exceeded"));
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "sparql",
      arguments: { query: "SELECT * WHERE { ?s ?p ?o }" },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("row cap exceeded");
  });

  it("validate on the main graph reads the cached report", async () => {
    getReport.mockResolvedValueOnce({ violations: [], warnings: [] });
    const client = await connectedClient(READER);
    const result = await client.callTool({ name: "validate", arguments: {} });
    expect(result.isError).not.toBe(true);
    expect(getReport).toHaveBeenCalled();
    expect(validateGraph).not.toHaveBeenCalled();
  });

  it("validate on a branch graph validates directly, uncached", async () => {
    validateGraph.mockResolvedValueOnce({ violations: [], warnings: [] });
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "validate",
      arguments: { graph: "urn:weave:branch:p1" },
    });
    expect(result.isError).not.toBe(true);
    expect(validateGraph).toHaveBeenCalledWith(
      fakeExecutor,
      expect.any(Object),
      "urn:weave:branch:p1",
    );
  });

  it("validate on a branch graph refuses cleanly when validation throws", async () => {
    validateGraph.mockRejectedValueOnce(new Error("no such branch"));
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "validate",
      arguments: { graph: "urn:weave:branch:gone" },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("no such branch");
  });

  it("happy path: write_wiki_page as a contributor with graph:stage", async () => {
    findProposal.mockResolvedValueOnce({ id: "p1", status: "open" });
    addProposalChange.mockResolvedValueOnce({
      entity: "brewing",
      kind: "Wiki page",
      tag: "PAGE",
      note: "<!-- because -->\n\n# Brewing",
    });
    const client = await connectedClient(STEWARD);
    const result = await client.callTool({
      name: "write_wiki_page",
      arguments: {
        proposalId: "p1",
        path: "brewing",
        markdown: "# Brewing",
        note: "because",
      },
    });
    expect(result.isError).not.toBe(true);
    expect(addProposalChange).toHaveBeenCalledWith(
      "p1",
      {
        entity: "brewing",
        kind: "Wiki page",
        tag: "PAGE",
        note: "<!-- because -->\n\n# Brewing",
      },
      fakeExecutor,
    );
  });

  it("write_wiki_page is refused for a role without graph:stage", async () => {
    addProposalChange.mockClear();
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "write_wiki_page",
      arguments: { proposalId: "p1", path: "brewing", markdown: "# Brewing", note: "n" },
    });
    expect(result.isError).toBe(true);
    expect(addProposalChange).not.toHaveBeenCalled();
  });

  it("write_wiki_page refuses when the proposal does not exist", async () => {
    findProposal.mockResolvedValueOnce(null);
    const client = await connectedClient(STEWARD);
    const result = await client.callTool({
      name: "write_wiki_page",
      arguments: {
        proposalId: "nope",
        path: "brewing",
        markdown: "# Brewing",
        note: "n",
      },
    });
    expect(result.isError).toBe(true);
    expect(addProposalChange).not.toHaveBeenCalled();
  });

  it("write_wiki_page refuses when the proposal vanishes between lookup and stage", async () => {
    findProposal.mockResolvedValueOnce({ id: "p1", status: "open" });
    addProposalChange.mockResolvedValueOnce(null);
    const client = await connectedClient(STEWARD);
    const result = await client.callTool({
      name: "write_wiki_page",
      arguments: { proposalId: "p1", path: "brewing", markdown: "# Brewing", note: "n" },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("No proposal");
  });

  it("propose_mutations without a valid proposal refuses and never stages", async () => {
    findProposal.mockResolvedValueOnce(null);
    const client = await connectedClient(CONTRIBUTOR);
    const result = await client.callTool({
      name: "propose_mutations",
      arguments: {
        proposalId: "nope",
        changes: [
          {
            entity: "x",
            kind: "system",
            note: "n",
            triples: [
              {
                op: "add",
                s: "https://a/s",
                p: "https://a/p",
                o: { type: "iri", value: "https://a/o" },
              },
            ],
          },
        ],
      },
    });
    expect(result.isError).toBe(true);
    expect(addProposalChange).not.toHaveBeenCalled();
  });

  const oneTriple = [
    {
      op: "add" as const,
      s: "https://a/s",
      p: "https://a/p",
      o: { type: "iri" as const, value: "https://a/o" },
    },
  ];

  it("propose_mutations is refused for a role without graph:stage", async () => {
    addProposalChange.mockClear();
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "propose_mutations",
      arguments: {
        proposalId: "p1",
        changes: [{ entity: "x", kind: "system", note: "n", triples: oneTriple }],
      },
    });
    expect(result.isError).toBe(true);
    expect(addProposalChange).not.toHaveBeenCalled();
  });

  it("happy path: propose_mutations stages every change in order", async () => {
    findProposal.mockResolvedValueOnce({ id: "p1", status: "open" });
    addProposalChange
      .mockResolvedValueOnce({
        entity: "x",
        kind: "system",
        tag: "ADD",
        note: "first",
      })
      .mockResolvedValueOnce({
        entity: "y",
        kind: "system",
        tag: "ADD",
        note: "second",
      });
    const client = await connectedClient(CONTRIBUTOR);
    const result = await client.callTool({
      name: "propose_mutations",
      arguments: {
        proposalId: "p1",
        changes: [
          { entity: "x", kind: "system", note: "first", triples: oneTriple },
          { entity: "y", kind: "system", note: "second", triples: oneTriple },
        ],
      },
    });
    expect(result.isError).not.toBe(true);
    expect(addProposalChange).toHaveBeenCalledTimes(2);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain('"proposalId":"p1"');
  });

  it("refuses a change naming a kind the ontology does not define", async () => {
    findProposal.mockResolvedValueOnce({ id: "p1", status: "open" });
    lookupDefinedMock.mockResolvedValueOnce(null as unknown as string);
    const client = await connectedClient(CONTRIBUTOR);
    const result = await client.callTool({
      name: "propose_mutations",
      arguments: {
        proposalId: "p1",
        changes: [
          { entity: "x", kind: "quantum-flux-capacitor", note: "n", triples: oneTriple },
        ],
      },
    });
    expect(result.isError).toBe(true);
    expect(addProposalChange).not.toHaveBeenCalled();
    const text = (result.content as { type: string; text: string }[])[0].text;
    expect(text).toContain("propose the type first");
  });

  it("lists axioms with their rule bodies", async () => {
    listAxioms.mockResolvedValueOnce([
      {
        iri: "urn:weave:axiom:1",
        kind: "derivation",
        label: "example",
        graph: "urn:weave:policy:core",
        enabled: true,
        severity: null,
        source: null,
        quote: null,
      },
    ]);
    ruleBodies.mockResolvedValueOnce(
      new Map([["urn:weave:axiom:1", "CONSTRUCT { ?s a ?c } WHERE { ?s a ?c }"]]),
    );
    const client = await connectedClient(READER);
    const result = await client.callTool({ name: "list_axioms", arguments: {} });
    expect(result.isError).not.toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("urn:weave:axiom:1");
    expect(first.text).toContain("CONSTRUCT");
  });

  it("reports competency failures with expected and got", async () => {
    runQuestions.mockResolvedValueOnce({
      passed: 1,
      total: 3,
      results: [
        {
          id: "cq-pass",
          question: "Is Kitchen a domain?",
          passed: true,
          inert: false,
          expected: "true",
          got: "true",
        },
        {
          id: "cq-fail",
          question: "Does a domain own the loyalty driver?",
          passed: false,
          inert: false,
          expected: "true",
          got: "false",
        },
        {
          id: "cq-inert",
          question: "Does the invented term hold?",
          passed: false,
          inert: true,
          expected: "true",
          got: "cannot run: no type, property or entity named 'urn:weave:invented'",
        },
      ],
    });
    const client = await connectedClient(READER);
    const result = await client.callTool({ name: "competency_check", arguments: {} });
    expect(result.isError).not.toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    const body = JSON.parse(first.text) as {
      passed: number;
      total: number;
      failures: { question: string; inert: boolean; expected: string; got: string }[];
    };
    expect(body).toEqual({
      passed: 1,
      total: 3,
      failures: [
        {
          question: "Does a domain own the loyalty driver?",
          inert: false,
          expected: "true",
          got: "false",
        },
        {
          question: "Does the invented term hold?",
          inert: true,
          expected: "true",
          got: "cannot run: no type, property or entity named 'urn:weave:invented'",
        },
      ],
    });
  });

  it("answers constraints_for with checks and derivations for a seeded entity", async () => {
    matchMock.mockReturnValueOnce([{ object: { value: "bellbird:kind/System" } }]);
    getReport.mockResolvedValueOnce({
      report: {
        results: [
          {
            focusNode: "bellbird:system/x",
            resultPath: "bellbird:owner",
            inversePath: false,
            value: null,
            resultSeverity: "Violation",
            sourceShape: "urn:weave:axiom:check-owner",
            sourceConstraintComponent: "sh:MinCountConstraintComponent",
            resultMessage: "owner is required",
          },
        ],
      },
    });
    latestDerivations.mockResolvedValueOnce(["owlrl:cax-sco"]);
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "constraints_for",
      arguments: { iri: "bellbird:system/x" },
    });
    expect(result.isError).not.toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("bellbird:kind/System");
    expect(first.text).toContain("check-owner");
    expect(first.text).toContain("owlrl:cax-sco");
  });

  const CARD_DATA_IRI = "https://ont.bellbird.coffee/CardDataShape";
  const cardDataShape = {
    id: CARD_DATA_IRI,
    targetKind: "field",
    path: { predicate: "https://ont.bellbird.coffee/classification", inverse: false },
    severity: "Violation",
    constraint: { component: "sh:HasValueConstraintComponent", hasValue: "restricted" },
    message: "A field holding cardholder data must be classified restricted.",
  };
  const cardDataProvenance = {
    document: "PCI-DSS SAQ-A",
    section: "§3.4",
    quote: "The PAN MUST be rendered unreadable anywhere it is stored or displayed.",
  };

  it("compile_policy compiles a check axiom to Cedar for a steward", async () => {
    getAxiom.mockResolvedValueOnce({
      iri: CARD_DATA_IRI,
      kind: "check",
      label: "CardDataShape",
      graph: "urn:weave:policy:PCI-DSS%20SAQ-A",
      enabled: true,
      severity: "violation",
      source: "PCI-DSS SAQ-A §3.4",
      quote: null,
    });
    provenanceForAxiom.mockResolvedValueOnce(cardDataProvenance);
    parseShapes.mockReturnValueOnce([cardDataShape]);
    const client = await connectedClient(STEWARD);
    const result = await client.callTool({
      name: "compile_policy",
      arguments: { axiomIri: CARD_DATA_IRI, target: "cedar" },
    });
    expect(result.isError).not.toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("forbid (principal, action, resource)");
    expect(first.text).toContain('resource.classification != \\"restricted\\"');
    expect(first.text).toContain("PCI-DSS SAQ-A");
  });

  it("compile_policy refuses a role without governance:shape", async () => {
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "compile_policy",
      arguments: { axiomIri: CARD_DATA_IRI, target: "cedar" },
    });
    expect(result.isError).toBe(true);
    expect(getAxiom).not.toHaveBeenCalled();
  });

  it("compile_policy rejects a target other than cedar at the schema", async () => {
    const client = await connectedClient(STEWARD);
    const result = await client.callTool({
      name: "compile_policy",
      arguments: { axiomIri: CARD_DATA_IRI, target: "rego" },
    });
    expect(result.isError).toBe(true);
    expect(getAxiom).not.toHaveBeenCalled();
  });

  it("compile_policy names the shape it cannot compile", async () => {
    getAxiom.mockResolvedValueOnce({
      iri: CARD_DATA_IRI,
      kind: "check",
      label: "CardDataShape",
      graph: "urn:weave:policy:PCI-DSS%20SAQ-A",
      enabled: true,
      severity: "violation",
      source: "PCI-DSS SAQ-A §3.4",
      quote: null,
    });
    provenanceForAxiom.mockResolvedValueOnce(cardDataProvenance);
    parseShapes.mockReturnValueOnce([
      {
        ...cardDataShape,
        constraint: { component: "sh:PatternConstraintComponent", pattern: "^x$" },
      },
    ]);
    const client = await connectedClient(STEWARD);
    const result = await client.callTool({
      name: "compile_policy",
      arguments: { axiomIri: CARD_DATA_IRI, target: "cedar" },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("sh:pattern does not compile to Cedar yet");
  });

  it("compile_policy refuses when no policy document cites the axiom", async () => {
    getAxiom.mockResolvedValueOnce({
      iri: CARD_DATA_IRI,
      kind: "check",
      label: "CardDataShape",
      graph: "urn:weave:policy:workspace",
      enabled: true,
      severity: "violation",
      source: null,
      quote: null,
    });
    provenanceForAxiom.mockResolvedValueOnce(null);
    const client = await connectedClient(STEWARD);
    const result = await client.callTool({
      name: "compile_policy",
      arguments: { axiomIri: CARD_DATA_IRI, target: "cedar" },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("Refused: no policy-document statement cites axiom");
    expect(parseShapes).not.toHaveBeenCalled();
  });

  it("compile_policy refuses an unknown axiom iri", async () => {
    getAxiom.mockResolvedValueOnce(null);
    const client = await connectedClient(STEWARD);
    const result = await client.callTool({
      name: "compile_policy",
      arguments: { axiomIri: "urn:weave:axiom:nope", target: "cedar" },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("No axiom at");
    expect(provenanceForAxiom).not.toHaveBeenCalled();
  });

  it("answers may_i with blocking violations and would-derive facts", async () => {
    const before = { results: [] };
    const after = { results: [{ resultSeverity: "Warning", focusNode: "x" }] };
    loadDeltaView.mockResolvedValueOnce({}).mockResolvedValueOnce({});
    validateGraph.mockResolvedValueOnce(before).mockResolvedValueOnce(after);
    blockingViolations.mockReturnValueOnce([]);
    loadRules.mockResolvedValueOnce({ rules: [], skipped: [] });
    runFixpoint.mockReturnValueOnce({
      status: "fixed",
      iterations: 1,
      fired: [
        {
          axiomIri: "owlrl:cax-sco",
          iteration: 1,
          quad: {
            subject: { value: "bellbird:system/x" },
            predicate: { value: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type" },
            object: { value: "bellbird:kind/Base" },
          },
          premises: new Map(),
        },
      ],
    });
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "may_i",
      arguments: {
        changes: [
          {
            op: "add",
            s: "bellbird:system/x",
            p: "bellbird:owner",
            o: { type: "literal", value: "Jordan" },
          },
        ],
      },
    });
    expect(result.isError).not.toBe(true);
    const text = (result.content as { type: string; text: string }[])[0].text;
    expect(text).toContain('"allowed":true');
    expect(text).toContain("owlrl:cax-sco");
  });

  it("happy path: run_derivation as a contributor", async () => {
    startDerivationRun.mockResolvedValueOnce("run-1");
    const client = await connectedClient(CONTRIBUTOR);
    const result = await client.callTool({
      name: "run_derivation",
      arguments: {},
    });
    expect(result.isError).not.toBe(true);
    expect(startDerivationRun).toHaveBeenCalledWith(
      "urn:weave:graph:main",
      "Name for u-contrib",
    );
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("run-1");
  });

  it("refuses run_derivation for a reader token", async () => {
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "run_derivation",
      arguments: {},
    });
    expect(result.isError).toBe(true);
    expect(startDerivationRun).not.toHaveBeenCalled();
  });

  it("explains an asserted fact with no proof", async () => {
    matchQuads.mockResolvedValueOnce({
      rows: [
        {
          g: { kind: "iri", value: "urn:weave:graph:main" },
          s: { kind: "iri", value: "bellbird:system/x" },
          p: { kind: "iri", value: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type" },
          o: { kind: "iri", value: "bellbird:kind/System" },
        },
      ],
      total: 1,
    });
    findLatestDerivedFact.mockResolvedValueOnce(null);
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "explain_fact",
      arguments: {
        s: "bellbird:system/x",
        p: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
        o: "bellbird:kind/System",
      },
    });
    expect(result.isError).not.toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain('"asserted":true');
    expect(first.text).toContain('"proof":null');
    expect(getRunWithFacts).not.toHaveBeenCalled();
  });

  it("explains a derived fact with a proof tree", async () => {
    matchQuads.mockResolvedValueOnce({ rows: [], total: 0 });
    const derivedRow = {
      runId: "run-1",
      seq: 0,
      axiomIri: "owlrl:cax-sco",
      iteration: 1,
      s: "bellbird:system/x",
      p: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
      o: "bellbird:kind/Base",
      oKind: "NamedNode",
      oDatatype: "",
      oLang: "",
      premises: {},
      status: "pending" as const,
    };
    findLatestDerivedFact.mockResolvedValueOnce(derivedRow);
    getRunWithFacts.mockResolvedValueOnce({
      id: "run-1",
      graph: "urn:weave:graph:main",
      status: "done" as const,
      requestedBy: "test",
      startedAt: "now",
      finishedAt: "now",
      iterations: 1,
      derived: 1,
      detail: null,
      facts: [derivedRow],
    });
    loadRules.mockResolvedValueOnce({
      rules: [{ iri: "owlrl:cax-sco", label: "Class subsumption" }],
      skipped: [],
    });
    proofTree.mockReturnValueOnce({
      fact: { s: derivedRow.s, p: derivedRow.p, o: { type: "iri", value: derivedRow.o } },
      axiomIri: "owlrl:cax-sco",
      children: [],
    });
    renderProof.mockResolvedValueOnce({
      sentence: "x is a Base",
      axiomIri: "owlrl:cax-sco",
      axiomLabel: "Class subsumption",
      children: [],
    });
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "explain_fact",
      arguments: {
        s: derivedRow.s,
        p: derivedRow.p,
        o: derivedRow.o,
      },
    });
    expect(result.isError).not.toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain('"asserted":false');
    expect(first.text).toContain("x is a Base");
    expect(first.text).toContain("owlrl:cax-sco");
  });

  it("happy path: apply_derivation as a steward", async () => {
    applyRun.mockResolvedValueOnce({ proposalId: "prop-1", applied: 2, excluded: 1 });
    const client = await connectedClient(STEWARD);
    const result = await client.callTool({
      name: "apply_derivation",
      arguments: { runId: "run-1", exclude: [3] },
    });
    expect(result.isError).not.toBe(true);
    expect(applyRun).toHaveBeenCalledWith(
      "run-1",
      "Name for u-steward",
      [3],
      fakeExecutor,
    );
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("prop-1");
  });

  it("refuses apply_derivation for a reader token", async () => {
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "apply_derivation",
      arguments: { runId: "run-1" },
    });
    expect(result.isError).toBe(true);
    expect(applyRun).not.toHaveBeenCalled();
  });

  it("reports impact with affected nodes, owners and checks at risk", async () => {
    neighborhood.mockResolvedValueOnce({
      nodes: [
        { iri: "bellbird:system/y", name: "Y", kind: "system", hops: 1, via: "owns" },
      ],
      edges: [],
    });
    loadGraph.mockResolvedValueOnce({
      nodes: [
        {
          id: "n-y",
          iri: "bellbird:system/y",
          kind: "system",
          name: "Y",
          x: 0,
          y: 0,
          status: "published",
          updated: "now",
          updatedBy: "test",
          domain: "d",
          values: { owner: "Jordan Barnard" },
        },
      ],
      edges: [],
    });
    getReport.mockResolvedValueOnce({
      report: {
        results: [
          {
            focusNode: "bellbird:system/y",
            resultPath: "bellbird:owner",
            inversePath: false,
            value: null,
            resultSeverity: "Violation",
            sourceShape: "urn:weave:axiom:check-owner",
            sourceConstraintComponent: "sh:MinCountConstraintComponent",
            resultMessage: "owner is required",
          },
        ],
      },
    });
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "impact_of",
      arguments: { iri: "bellbird:system/x" },
    });
    expect(result.isError).not.toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("bellbird:system/y");
    expect(first.text).toContain("owns");
    expect(first.text).toContain("Jordan Barnard");
    expect(first.text).toContain("check-owner");
  });

  it("reports no impact for an unknown entity", async () => {
    neighborhood.mockResolvedValueOnce(null);
    const client = await connectedClient(READER);
    const result = await client.callTool({
      name: "impact_of",
      arguments: { iri: "bellbird:system/nope" },
    });
    expect(result.isError).toBe(true);
    const first = (result.content as { type: string; text: string }[])[0];
    expect(first.text).toContain("No entity at");
  });
});
