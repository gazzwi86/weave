// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { expectProblem, jsonReq, sseEvents } from "@/lib/api/test-utils";
import { ModelUnavailableError, NoModelKeyError } from "@/lib/ai/complete";
import type { AskResponse } from "@/lib/schemas/ask";

/*
 * The model and the ontology summary are mocked — a unit test asserts the LOOP
 * (generate → run → one repair → honest empty), not model quality; that is the
 * evals' job (prompts/evals). The store is the empty in-process one, so every
 * generated query legitimately returns zero rows — which is exactly what the
 * honest-empty contract needs.
 */
// The real classes for the vocabulary-check tests: only weave:Actor exists,
// so a query minted around weave:Team is exactly the "invented vocabulary"
// case the check exists to catch.
const REAL_CLASSES = new Set(["https://weave#Actor"]);
vi.mock("@/lib/store/ontology", () => ({
  ontologyIndex: () => Promise.resolve("Classes: (none)"),
  ontologyVocabulary: () =>
    Promise.resolve({ classes: REAL_CLASSES, connectors: new Set() }),
  PROMPT_PREFIXES:
    "PREFIX x: <http://x#>\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\n" +
    "PREFIX skos: <http://www.w3.org/2004/02/skos/core#>\n" +
    "PREFIX weave: <https://weave#>\nPREFIX bellbird: <https://bellbird#>",
}));
// The route binds the prompt's graph tools to an executor. Unit tests run with
// DATABASE_URL unset, and the real `getPool()` refuses that outright — the same
// stand-in the utterances route test uses, for the same reason. No tool BODY
// runs here: the model is mocked, so nothing ever reaches this object.
vi.mock("@/lib/db/pool", () => ({ getPool: () => ({}) }));

const complete = vi.hoisted(() => vi.fn());
/** Tool names offered to the model, one entry per model call. */
const toolNames = vi.hoisted(() => [] as string[][]);
vi.mock("@/lib/ai/complete", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/complete")>()),
  // The stub answers with the model TEXT, then replays it through `onChunk` as
  // two halves so the route's token forwarding is exercised without a live
  // endpoint. How a REAL stream chunks is pinned in ai/complete.test.ts against
  // a captured Ollama fixture, not in every caller suite.
  streamComplete: async (
    tier: unknown,
    prompt: unknown,
    onChunk: (c: { kind: string; text: string }) => void,
    _x: unknown,
    opts?: {
      tools?: Record<string, unknown>;
      onTool?: (a: { name: string; phase: string; detail?: string }) => void;
    },
  ) => {
    // The tools the ROUTE built from the prompt's frontmatter, recorded so a
    // test can assert the prompt's declaration reached the model call.
    toolNames.push(Object.keys(opts?.tools ?? {}));
    // One scripted lookup per call, so the route's `tool` forwarding is
    // exercised without a live model deciding whether to look anything up.
    opts?.onTool?.({ name: "search", phase: "call", detail: "query: refund" });
    opts?.onTool?.({ name: "search", phase: "result" });
    const text = (await complete(tier, prompt)) as string;
    const half = Math.ceil(text.length / 2);
    onChunk({ kind: "text", text: text.slice(0, half) });
    onChunk({ kind: "text", text: text.slice(half) });
    return {
      text,
      model: "test-model",
      provider: "Test",
      inputTokens: 0,
      outputTokens: 0,
    };
  },
}));

import { POST } from "./route";

const post = (question: unknown) => POST(jsonReq("/api/v1/ask", "POST", { question }));

/** The terminal `result` payload — what used to be the whole JSON body. */
const resultOf = async (res: Response): Promise<AskResponse> => {
  const events = await sseEvents(res);
  const last = events.at(-1);
  if (last?.event !== "result") {
    throw new Error(`expected a terminal result event, got ${JSON.stringify(last)}`);
  }
  return last.data as AskResponse;
};

describe("POST /api/v1/ask", () => {
  beforeEach(() => {
    complete.mockReset();
    toolNames.length = 0;
    // The honest-empty contract needs the empty in-process store. With
    // DATABASE_URL set (CI's quality job) `guardedQuery` forks the worker and
    // reads the seeded graph instead, so every query returns rows. Unset it here
    // so this suite tests the loop, not the seed.
    vi.stubEnv("DATABASE_URL", undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("offers the model exactly the tools the prompt declared, and streams each step", async () => {
    complete.mockResolvedValueOnce(
      "SELECT ?s WHERE { GRAPH <urn:weave:graph:main> { ?s ?p ?o } } LIMIT 5",
    );
    const events = await sseEvents(await post("what refunds are there?"));

    // prompts/nl2sparql.generate.md's `tools:` line, reaching the model call.
    expect(toolNames[0]).toEqual([
      "search",
      "get_entity",
      "neighborhood",
      "glossary_lookup",
    ]);
    // A lookup is not silence: it reaches the client as its own event, before
    // any token, so twenty seconds of searching cannot read as a hung model.
    expect(events.filter((e) => e.event === "tool")).toEqual([
      { event: "tool", data: { name: "search", phase: "call", detail: "query: refund" } },
      { event: "tool", data: { name: "search", phase: "result" } },
    ]);
    // Additive, not breaking: the terminal event a pre-tool client waits for is
    // still the last thing on the stream.
    expect(events.at(-1)?.event).toBe("result");
  });

  it("returns the generated query inspectably, with an honest-empty note", async () => {
    complete.mockResolvedValueOnce(
      "```sparql\nSELECT ?s WHERE { GRAPH <urn:weave:graph:main> { ?s ?p ?o } } LIMIT 5\n```",
    );
    const res = await post("which systems have no owner?");
    expect(res.status).toBe(200);
    const body = await resultOf(res);
    expect(body.sparql).toBe(
      "PREFIX x: <http://x#>\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\n" +
        "PREFIX skos: <http://www.w3.org/2004/02/skos/core#>\n" +
        "PREFIX weave: <https://weave#>\nPREFIX bellbird: <https://bellbird#>\n" +
        "SELECT ?s WHERE { GRAPH <urn:weave:graph:main> { ?s ?p ?o } } LIMIT 5",
    );
    expect(body.repaired).toBe(false);
    expect(body.result?.form).toBe("SELECT");
    expect(body.note).toContain("coverage gap");
  });

  // Fix 1: models (qwen2.5-coder, glm4) routinely omit PREFIX declarations
  // despite the prompt saying to include them — the route must inject the
  // block itself rather than trusting the model.
  it("injects PROMPT_PREFIXES so a prefix-less generated query still runs", async () => {
    complete.mockResolvedValueOnce(
      "SELECT ?s WHERE { GRAPH <urn:weave:graph:main> { ?s a x:Thing } } LIMIT 5",
    );
    const body = await resultOf(await post("anything"));
    expect(body.sparql.startsWith("PREFIX x: <http://x#>\n")).toBe(true);
    expect(complete).toHaveBeenCalledTimes(1); // no repair pass needed
    expect(body.note).not.toContain("could not run");
  });

  // Fix 3: an empty result with no GRAPH clause is a malformed query (default
  // graph is empty on purpose), not a genuine coverage gap — reporting it as
  // one would be silently wrong.
  it("reports a query with no GRAPH clause as unscoped, not as a coverage gap", async () => {
    complete.mockResolvedValueOnce("SELECT ?s WHERE { ?s a x:Team } LIMIT 5");
    const body = await resultOf(await post("which teams own which products?"));
    expect(body.result).toBeDefined();
    expect(body.note).toContain("did not scope to the main graph");
    expect(body.note).not.toContain("coverage gap");
  });

  it("repairs once on an engine error, then stops", async () => {
    complete
      .mockResolvedValueOnce("SELECT ?s WHERE { broken (") // parse error
      .mockResolvedValueOnce("ASK { GRAPH <urn:weave:graph:main> { ?s ?p ?o } }"); // the one repair
    const body = await resultOf(await post("anything"));
    expect(complete).toHaveBeenCalledTimes(2);
    expect(body.repaired).toBe(true);
    expect(body.result?.form).toBe("ASK");
  });

  // Fix 2: the repair prompt is told the failed query and the engine error but,
  // without the prefix block, has no way to know what an undeclared prefix like
  // `weave:` expands to — pass PROMPT_PREFIXES into the repair call too.
  it("gives the repair pass the prefixes it needs to fix a missing-PREFIX error", async () => {
    complete
      .mockResolvedValueOnce("SELECT ?s WHERE { broken (")
      .mockResolvedValueOnce("ASK { GRAPH <urn:weave:graph:main> { ?s ?p ?o } }");
    // Drained, not just awaited: POST returns as soon as the stream OPENS, so
    // the loop has not run yet at that point.
    await sseEvents(await post("anything"));
    const repairPromptText = complete.mock.calls[1]?.[1] as string;
    expect(repairPromptText).toContain("PREFIX x: <http://x#>");
  });

  it("shows the failure when the repair also fails", async () => {
    complete
      .mockResolvedValueOnce("SELECT ?s WHERE { broken (")
      .mockResolvedValueOnce("CANNOT_REPAIR");
    const body = await resultOf(await post("anything"));
    expect(body.repaired).toBe(true);
    expect(body.result).toBeUndefined();
    expect(body.note).toContain("could not run");
  });

  it("answers the degraded state with a recoverable connect-a-key error event", async () => {
    complete.mockRejectedValueOnce(new NoModelKeyError());
    const events = await sseEvents(await post("anything"));
    const last = events.at(-1);
    expect(last?.event).toBe("error");
    expect(last?.data).toMatchObject({ recoverable: true });
    expect((last?.data as { message: string }).message).toContain("connect a key");
    expect(events.some((e) => e.event === "result")).toBe(false);
  });

  it("marks a wrong-tier/model config problem recoverable, not a server fault", async () => {
    complete.mockRejectedValueOnce(
      new ModelUnavailableError("No connected provider offers 'claude-haiku-4-5'."),
    );
    const last = (await sseEvents(await post("anything"))).at(-1);
    expect(last?.event).toBe("error");
    expect(last?.data).toMatchObject({
      recoverable: true,
      message: "No connected provider offers 'claude-haiku-4-5'.",
    });
  });

  it("reports a genuine bug as a bare error event, with no recoverable flag", async () => {
    complete.mockRejectedValueOnce(new TypeError("undefined is not a function"));
    const last = (await sseEvents(await post("anything"))).at(-1);
    expect(last?.event).toBe("error");
    expect(last?.data).toEqual({ message: "undefined is not a function" });
  });

  it("streams the query as it generates, then names each phase in order", async () => {
    complete.mockResolvedValueOnce(
      "SELECT ?s WHERE { GRAPH <urn:weave:graph:main> { ?s ?p ?o } }",
    );
    const events = await sseEvents(await post("anything"));

    expect(events.map((e) => e.event)).toEqual([
      "phase",
      // The scripted lookup the streamComplete stub always makes; the tool
      // contract itself is asserted in its own case above.
      "tool",
      "tool",
      "token",
      "token",
      "phase",
      "result",
    ]);
    expect(events.filter((e) => e.event === "phase").map((e) => e.data)).toEqual([
      { phase: "generating", attempt: 1 },
      { phase: "running", attempt: 1 },
    ]);
    // Concatenated tokens ARE the raw generation — the client can show it live.
    expect(
      events
        .filter((e) => e.event === "token")
        .map((e) => (e.data as { text: string }).text)
        .join(""),
    ).toBe("SELECT ?s WHERE { GRAPH <urn:weave:graph:main> { ?s ?p ?o } }");
  });

  it("announces the repair pass as attempt 2 so a client resets its buffer", async () => {
    complete
      .mockResolvedValueOnce("SELECT ?s WHERE { broken (")
      .mockResolvedValueOnce("ASK { GRAPH <urn:weave:graph:main> { ?s ?p ?o } }");
    const phases = (await sseEvents(await post("anything")))
      .filter((e) => e.event === "phase")
      .map((e) => e.data);
    expect(phases).toEqual([
      { phase: "generating", attempt: 1 },
      { phase: "running", attempt: 1 },
      { phase: "repairing", attempt: 2 },
      { phase: "running", attempt: 2 },
    ]);
  });

  // The live failure this fix targets: the model invents weave:Team, which
  // parses and runs but can never match anything because it isn't a real
  // class. Without the check, this reports as a coverage gap; with it, the
  // unknown term feeds the repair pass and — since the repair here also
  // invents vocabulary — the final note names the real culprit.
  it("repairs when the query parses and runs but references an unknown weave: class", async () => {
    complete
      .mockResolvedValueOnce(
        "SELECT ?team ?name WHERE { GRAPH <urn:weave:graph:main> { ?team a weave:Team ; rdfs:label ?name . } }",
      )
      .mockResolvedValueOnce(
        "SELECT ?team ?name WHERE { GRAPH <urn:weave:graph:main> { ?team a weave:Team ; rdfs:label ?name . } }",
      );
    const body = await resultOf(await post("List every team and its name"));
    expect(complete).toHaveBeenCalledTimes(2); // the repair pass fired
    expect(body.repaired).toBe(true);
    expect(body.note).toContain("weave:Team");
    expect(body.note).not.toContain("likely a coverage gap");
    // the repair pass was told the real classes
    const repairPromptText = complete.mock.calls[1]?.[1] as string;
    expect(repairPromptText).toContain("weave:Actor");
  });

  // Negative: real vocabulary — a real class, rdfs:/skos: terms, and a full
  // IRI under a namespace the ontology doesn't own — must never be flagged.
  it("does not flag real vocabulary, rdf/rdfs/skos terms, or an unrelated full IRI", async () => {
    complete.mockResolvedValueOnce(
      "SELECT ?a ?name ?pref WHERE { GRAPH <urn:weave:graph:main> { " +
        "?a a weave:Actor ; rdfs:label ?name ; skos:prefLabel ?pref ; " +
        "<https://example.org/unrelated#thing> ?x . } }",
    );
    const body = await resultOf(await post("list actors"));
    expect(complete).toHaveBeenCalledTimes(1); // no repair triggered
    expect(body.repaired).toBe(false);
    expect(body.note).toContain("coverage gap");
  });

  it("rejects a missing question", async () => {
    const body = await expectProblem(
      await post(""),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
  });
});
