import { describe, expect, it } from "vitest";

import type { OperationPolicyRow } from "@/lib/schemas/operation-policy";

import {
  diffToChange,
  draftFromRow,
  matrixReducer,
  type MatrixState,
} from "./agentPermissionsDerive";

const ROW: OperationPolicyRow = {
  iri: "https://ont.bellbird.coffee/task/make-drink",
  label: "Make drink",
  agentExecutable: true,
  humanOnly: false,
  reason: null,
  escalatesTo: null,
  escalatesToLabel: null,
  escalationWindow: null,
};

describe("diffToChange", () => {
  it("diffs one edited cell into a del+add triple", () => {
    const draft = { ...draftFromRow(ROW), humanOnly: true };
    const change = diffToChange(ROW, draft);
    expect(change?.triples).toEqual([
      {
        op: "del",
        s: ROW.iri,
        p: "https://weave.io/ontology/humanOnly",
        o: {
          type: "literal",
          value: "false",
          datatype: "http://www.w3.org/2001/XMLSchema#boolean",
        },
      },
      {
        op: "add",
        s: ROW.iri,
        p: "https://weave.io/ontology/humanOnly",
        o: {
          type: "literal",
          value: "true",
          datatype: "http://www.w3.org/2001/XMLSchema#boolean",
        },
      },
    ]);
  });

  it("returns null for an untouched row", () => {
    expect(diffToChange(ROW, draftFromRow(ROW))).toBeNull();
  });

  it("keeps an unset cell out of staged triples", () => {
    // Only humanOnly changes; reason/escalatesTo/escalationWindow stay null
    // before and after, so they contribute no triple.
    const draft = { ...draftFromRow(ROW), humanOnly: true };
    const change = diffToChange(ROW, draft);
    const predicates = change?.triples?.map((t) => t.p) ?? [];
    expect(predicates.every((p) => p === "https://weave.io/ontology/humanOnly")).toBe(
      true,
    );
    expect(change?.triples).toHaveLength(2);
  });

  it("stages escalatesTo as an iri term not a literal", () => {
    const draft = {
      ...draftFromRow(ROW),
      escalatesTo: "https://ont.bellbird.coffee/actor/founder-gm",
    };
    const change = diffToChange(ROW, draft);
    const added = change?.triples?.find((t) => t.op === "add");
    expect(added?.o).toEqual({
      type: "iri",
      value: "https://ont.bellbird.coffee/actor/founder-gm",
    });
  });
});

describe("matrixReducer", () => {
  it("bulk-sets a field across every selected row, not just one", () => {
    const rowB: OperationPolicyRow = { ...ROW, iri: "iri-b", agentExecutable: null };
    let state: MatrixState = matrixReducer(
      { drafts: {}, selected: new Set() },
      { type: "load", rows: [ROW, rowB] },
    );
    state = matrixReducer(state, { type: "toggleSelected", iri: ROW.iri });
    state = matrixReducer(state, { type: "toggleSelected", iri: rowB.iri });
    state = matrixReducer(state, {
      type: "setSelectedField",
      field: "agentExecutable",
      value: false,
    });
    expect(state.drafts[ROW.iri].agentExecutable).toBe(false);
    expect(state.drafts[rowB.iri].agentExecutable).toBe(false);
  });
});
