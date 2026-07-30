import { describe, expect, it } from "vitest";

import type { CanvasEdge } from "@ui/organisms/graph-canvas/model";

import { expandAround } from "./ExploreTemplate";

const EDGES: CanvasEdge[] = [
  { source: "a", target: "b", connector: "serving" },
  { source: "a", target: "c", connector: "manages" },
  { source: "d", target: "a", connector: "serving" },
  { source: "b", target: "e", connector: "serving" },
];

describe("expandAround", () => {
  it("lights the focus node and its neighbours through one connector only", () => {
    const out = expandAround({
      current: null,
      focusId: "a",
      connector: "serving",
      connectorLabel: "Serving",
      edges: EDGES,
    });
    // "b" is out-edge, "d" is in-edge; "c" is a different connector; "e" is a hop away.
    expect([...out.ids].sort((a, b) => a.localeCompare(b))).toEqual(["a", "b", "d"]);
    expect(out.labels).toEqual(["Serving"]);
  });

  it("is cumulative — expanding again from a newly lit node walks outwards", () => {
    const first = expandAround({
      current: null,
      focusId: "a",
      connector: "serving",
      connectorLabel: "Serving",
      edges: EDGES,
    });
    const second = expandAround({
      current: first,
      focusId: "b",
      connector: "serving",
      connectorLabel: "Serving",
      edges: EDGES,
    });
    expect([...second.ids].sort((a, b) => a.localeCompare(b))).toEqual([
      "a",
      "b",
      "d",
      "e",
    ]);
    // The same link type twice is one label, not two.
    expect(second.labels).toEqual(["Serving"]);
  });

  it("records each distinct link type used", () => {
    const first = expandAround({
      current: null,
      focusId: "a",
      connector: "serving",
      connectorLabel: "Serving",
      edges: EDGES,
    });
    const second = expandAround({
      current: first,
      focusId: "a",
      connector: "manages",
      connectorLabel: "Manages",
      edges: EDGES,
    });
    expect([...second.ids].sort((a, b) => a.localeCompare(b))).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
    expect(second.labels).toEqual(["Serving", "Manages"]);
  });
});
