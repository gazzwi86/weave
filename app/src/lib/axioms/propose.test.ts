// @vitest-environment node
/**
 * `scoreAxiomCandidate` (axioms-and-reasoner.md §9, §19.8 task 4): the
 * pre-scoring gate that stands between an AI-drafted axiom and a steward's
 * review queue. Every body here is compiled by the REAL SHACL/monotonicity
 * engines (`lib/shacl`, `lib/reason/monotonic.ts`) — nothing here mocks the
 * compile step, because "cannot execute" has to mean the same thing at draft
 * time as it does at review time.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "@/lib/db/pool";
import { renderShape, type ShapeRow } from "@/lib/shacl/render";

import type { ProjectedQuadRow } from "@/lib/sparql/terms";

import { scoreAxiomCandidate, type AxiomCandidate } from "./propose";

const MAIN_GRAPH = "urn:weave:graph:main";
const FIELD_CLASS = "https://weave.io/ontology/kind/Field";

/** The one row `targetClass` (shacl/validate.ts) needs to resolve the "field"
 *  kindId to its class IRI — present, so the shape COMPILES and previews;
 *  absent any `rdf:type <FIELD_CLASS>` instance, so it derives nothing. */
const FIELD_KIND_ROW: ProjectedQuadRow = {
  g_kind: 0,
  g_lexical: MAIN_GRAPH,
  s_kind: 0,
  s_lexical: FIELD_CLASS,
  p_lexical: "https://weave.io/ontology/kindId",
  o_kind: 2,
  o_lexical: "field",
  o_datatype: null,
  o_lang: null,
};

const SOURCE_TEXT =
  "Every field must carry a data classification: pick public, internal, confidential or restricted.";

/** A real, valid SHACL shape (governance.json's DatasetClassificationShape,
 *  re-rendered) — targets the seeded `field` kind, so the "derives nothing"
 *  preview needs a graph with at least one Field instance to go pending. */
const VALID_SHAPE_ROW: ShapeRow = {
  id: "TestClassificationShape",
  targetKind: "field",
  targetLabel: "Field",
  path: "classification",
  severity: "violation",
  constraint: "sh:path bellbird:classification · sh:minCount 1",
  message: "Every field must carry a data classification.",
  source: null,
  note: null,
};

function checkCandidate(overrides: Partial<AxiomCandidate> = {}): AxiomCandidate {
  return {
    kind: "check",
    label: "Fields must carry a classification",
    body: renderShape(VALID_SHAPE_ROW),
    quote: SOURCE_TEXT,
    confidence: 0.9,
    ...overrides,
  };
}

/** `loadGraph` (sparql/branch.ts) runs one query matching "FROM quad c" and
 *  hands back projected rows; an empty result set is a valid, empty graph. */
function fakeExecutor(rows: unknown[] = []): Executor {
  return {
    query: vi.fn().mockResolvedValue({ rows, rowCount: rows.length }),
  } as Executor;
}

describe("scoreAxiomCandidate", () => {
  it("rejects a candidate whose quote is not verbatim in the source", async () => {
    const c = checkCandidate({ quote: "a sentence that is not in the document" });
    const outcome = await scoreAxiomCandidate(fakeExecutor(), SOURCE_TEXT, c);
    expect(outcome.status).toBe("rejected");
    expect(outcome.reviewNote).toMatch(/not found verbatim/);
  });

  it("rejects a candidate naming an unknown type instead of drafting past it", async () => {
    const c = checkCandidate({ unknown_type: "PurchaseOrder" });
    const outcome = await scoreAxiomCandidate(fakeExecutor(), SOURCE_TEXT, c);
    expect(outcome.status).toBe("rejected");
    expect(outcome.reviewNote).toMatch(/PurchaseOrder/);
    expect(outcome.reviewNote).toMatch(/propose the type first/);
  });

  it("rejects a non-monotonic rule before any human sees it", async () => {
    const c: AxiomCandidate = {
      kind: "derivation",
      label: "Bad rule",
      body: "CONSTRUCT { ?s <urn:x> ?o } WHERE { OPTIONAL { ?s <urn:x> ?o } }",
      quote: SOURCE_TEXT,
      confidence: 0.9,
    };
    const outcome = await scoreAxiomCandidate(fakeExecutor(), SOURCE_TEXT, c);
    expect(outcome.status).toBe("rejected");
    expect(outcome.reviewNote).toMatch(/Does not compile/);
    expect(outcome.reviewNote).toMatch(/OPTIONAL/);
  });

  it("rejects a check body that is not valid SHACL Turtle", async () => {
    const c = checkCandidate({ body: "this is not turtle at all {{{" });
    const outcome = await scoreAxiomCandidate(fakeExecutor(), SOURCE_TEXT, c);
    expect(outcome.status).toBe("rejected");
    expect(outcome.reviewNote).toMatch(/Does not compile/);
  });

  it("flags a rule that derives nothing instead of rejecting it", async () => {
    // The Field class resolves (so the shape previews cleanly), but no
    // instance of it exists in the graph to check.
    const outcome = await scoreAxiomCandidate(
      fakeExecutor([FIELD_KIND_ROW]),
      SOURCE_TEXT,
      checkCandidate(),
    );
    expect(outcome.status).toBe("pending");
    expect(outcome.flagged).toBe(true);
    expect(outcome.reviewNote).toMatch(/Derives nothing/);
  });

  it("goes cleanly pending when the shape both compiles and catches something", async () => {
    const instanceRow: ProjectedQuadRow = {
      g_kind: 0,
      g_lexical: MAIN_GRAPH,
      s_kind: 0,
      s_lexical: "https://ont.bellbird.coffee/Field/customer-email",
      p_lexical: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
      o_kind: 0,
      o_lexical: FIELD_CLASS,
      o_datatype: null,
      o_lang: null,
    };
    const outcome = await scoreAxiomCandidate(
      fakeExecutor([FIELD_KIND_ROW, instanceRow]),
      SOURCE_TEXT,
      checkCandidate(),
    );
    expect(outcome.status).toBe("pending");
    expect(outcome.flagged).toBe(false);
    expect(outcome.reviewNote).toBeNull();
  });
});
