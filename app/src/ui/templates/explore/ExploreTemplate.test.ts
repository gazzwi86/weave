import { describe, expect, it } from "vitest";

import type { CanvasEdge } from "@ui/organisms/graph-canvas/model";

import { expandAround, isolateToggle } from "./ExploreTemplate";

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

describe("isolateToggle", () => {
  const ALL = ["driver", "capability", "constraint", "outcome"];

  it("isolating a kind hides everything else", () => {
    const hidden = isolateToggle([], ALL, "driver");
    expect([...hidden].sort((a, b) => a.localeCompare(b))).toEqual([
      "capability",
      "constraint",
      "outcome",
    ]);
  });

  it("isolating the same kind again clears the hidden list instead of a no-op re-set", () => {
    const once = isolateToggle([], ALL, "driver");
    const twice = isolateToggle(once, ALL, "driver");
    expect(twice).toEqual([]);
  });

  it("isolating a different kind while one is already isolated switches to the new one", () => {
    const first = isolateToggle([], ALL, "driver");
    const switched = isolateToggle(first, ALL, "capability");
    expect([...switched].sort((a, b) => a.localeCompare(b))).toEqual([
      "constraint",
      "driver",
      "outcome",
    ]);
  });
});
