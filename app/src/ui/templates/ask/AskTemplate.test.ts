import { describe, expect, it } from "vitest";

import type { AskPhaseEvent, AskTokenEvent } from "@/lib/schemas/ask";
import type { QueryResponse } from "@/lib/schemas/query";

import {
  askActivityLabel,
  compactIri,
  errorLineNumber,
  missingGraphScope,
  toolLabel,
} from "./AskTemplate";

describe("errorLineNumber", () => {
  it("reads the line out of an oxigraph parse error", () => {
    expect(
      errorLineNumber(
        "The store could not run this query: error at 11:5: expected one of HAVING, OFFSET, OPTIONAL, VALUES",
      ),
    ).toBe(11);
  });

  it("has no line for a failure that carries no position", () => {
    expect(errorLineNumber("The query exceeded its time budget.")).toBeUndefined();
    expect(errorLineNumber(undefined)).toBeUndefined();
  });
});

describe("compactIri", () => {
  it("folds known prefixes and leaves everything else alone", () => {
    expect(compactIri("https://ont.bellbird.coffee/serving")).toBe("bellbird:serving");
    expect(compactIri("https://weave.io/ontology/domain")).toBe("weave:domain");
    expect(compactIri("Order placed")).toBe("Order placed");
  });
});

describe("missingGraphScope", () => {
  const empty: QueryResponse = {
    form: "SELECT",
    tookMs: 0,
    vars: [],
    rows: [],
    truncated: false,
  };

  it("flags an empty result from a query that names no graph", () => {
    expect(missingGraphScope("SELECT ?s WHERE { ?s ?p ?o }", empty)).toBe(true);
  });

  it("stays quiet when the query already scopes to a graph", () => {
    expect(
      missingGraphScope(
        "SELECT ?s WHERE { GRAPH <urn:weave:graph:main> { ?s ?p ?o } }",
        empty,
      ),
    ).toBe(false);
    expect(missingGraphScope("DESCRIBE <a:b> FROM <urn:weave:graph:main>", empty)).toBe(
      false,
    );
  });

  it("stays quiet when there is a result, or none yet", () => {
    expect(
      missingGraphScope("SELECT ?s WHERE { ?s ?p ?o }", { ...empty, rows: [{ s: "x" }] }),
    ).toBe(false);
    expect(missingGraphScope("ASK { ?s ?p ?o }")).toBe(false);
  });

  it("does not flag a true ASK, which has no rows by nature", () => {
    expect(
      missingGraphScope("ASK { ?s ?p ?o }", {
        form: "ASK",
        tookMs: 0,
        boolean: true,
        truncated: false,
      }),
    ).toBe(false);
  });
});

describe("askActivityLabel", () => {
  const phase = (
    p: AskPhaseEvent["phase"],
    attempt: AskPhaseEvent["attempt"],
  ): AskPhaseEvent => ({ phase: p, attempt });

  it("says Starting before the first phase event arrives", () => {
    expect(askActivityLabel({})).toBe("Starting…");
  });

  it("names reasoning tokens as thinking on the first generate pass", () => {
    expect(
      askActivityLabel({ phase: phase("generating", 1), tokenKind: "reasoning" }),
    ).toBe("Thinking…");
  });

  it("names text tokens as writing the query on the first generate pass", () => {
    expect(askActivityLabel({ phase: phase("generating", 1), tokenKind: "text" })).toBe(
      "Writing the query…",
    );
  });

  it("distinguishes the repair generate pass from the first", () => {
    expect(
      askActivityLabel({ phase: phase("generating", 2), tokenKind: "reasoning" }),
    ).toBe("Rethinking the fix…");
    expect(askActivityLabel({ phase: phase("generating", 2), tokenKind: "text" })).toBe(
      "Rewriting the query…",
    );
  });

  it("names the running phase for both attempts", () => {
    expect(askActivityLabel({ phase: phase("running", 1) })).toBe("Running the query…");
    expect(askActivityLabel({ phase: phase("running", 2) })).toBe(
      "Running the repaired query…",
    );
  });

  it("names the repairing phase by token kind", () => {
    const kinds: (AskTokenEvent["kind"] | undefined)[] = ["reasoning", "text", undefined];
    const labels = kinds.map((tokenKind) =>
      askActivityLabel({ phase: phase("repairing", 2), tokenKind }),
    );
    expect(labels).toEqual([
      "Working out the fix…",
      "Rewriting the query…",
      "Diagnosing the failure…",
    ]);
  });

  it("outranks the token kind while a lookup is in flight, and yields when it lands", () => {
    // Twenty seconds inside `search` emits no tokens at all, so "Thinking…"
    // would be the surface lying about what is happening.
    expect(
      askActivityLabel({
        phase: phase("generating", 1),
        tokenKind: "reasoning",
        tool: { name: "search", phase: "call", detail: "query: refund" },
      }),
    ).toBe("Searching the graph for query: refund…");
    // A finished lookup is not activity: the tokens own the label again.
    expect(
      askActivityLabel({
        phase: phase("generating", 1),
        tokenKind: "reasoning",
        tool: { name: "search", phase: "result" },
      }),
    ).toBe("Thinking…");
  });
});

describe("toolLabel", () => {
  it("names the lookup and what it is looking for", () => {
    expect(toolLabel({ name: "search", phase: "call", detail: "query: refund" })).toBe(
      "Searching the graph for query: refund…",
    );
    expect(toolLabel({ name: "glossary_lookup", phase: "call" })).toBe(
      "Checking the glossary…",
    );
    // An unknown tool is still named honestly rather than hidden.
    expect(toolLabel({ name: "competency_check", phase: "call" })).toBe(
      "Calling competency_check…",
    );
    expect(toolLabel({ name: "search", phase: "error", detail: "refused" })).toBe(
      "Searching the graph failed…",
    );
  });
});
