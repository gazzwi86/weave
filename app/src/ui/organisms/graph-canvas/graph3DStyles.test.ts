import { describe, expect, it } from "vitest";

import { graph3DAccessors } from "./graph3DStyles";
import {
  strata3DLayout,
  type CanvasEdge,
  type CanvasNode,
  type ConnectorMeta,
  type KindMeta,
  type Link3D,
  type Node3D,
  type StratumMeta,
} from "./model";

const kinds: Record<string, KindMeta> = {
  actor: { label: "Actor", stratum: "generics", color: "#a1a1a1", shape: "circle" },
  domain: { label: "Domain", stratum: "generics", color: "#d2d2d2", shape: "box" },
  task: { label: "Task", stratum: "triggers", color: "#111111", shape: "pill" },
};
const strata: Record<string, StratumMeta> = {
  generics: { label: "Generics", color: "#g" },
  triggers: { label: "Triggers", color: "#t" },
};
const connectors: Record<string, ConnectorMeta> = {
  owns: { label: "Owns", dash: "", markerStart: "", markerEnd: "", weight: "" },
};

const n3 = (id: string, kind: string, stratum: string, name: string): Node3D => ({
  id,
  kind,
  stratum,
  name,
  x: 0,
  y: 0,
  z: 0,
  fx: 0,
  fy: 0,
  fz: 0,
});

const mkLink = (
  source: string,
  target: string,
  connector: string,
  inferred: boolean,
): Link3D => ({ source, target, connector, inferred });

describe("graph3DAccessors", () => {
  const n3d = [
    n3("a", "actor", "generics", "Alice"), // selected
    n3("b", "actor", "generics", "Bob"), // plain
    n3("d", "domain", "generics", "Sales"), // domain sizing
    n3("h", "task", "triggers", "Hidden"), // kind hidden → dimmed
    n3("g", "ghost", "generics", "Ghost"), // unknown kind → fallback colour
  ];
  const acc = graph3DAccessors({
    n3d,
    kinds,
    connectors,
    strata,
    hiddenKinds: ["task"],
    hiddenConnectors: ["serving"],
    stratumFocus: "all",
    spotlightIds: null,
    selectedId: "a",
  });

  it("colours dimmed / known / unknown nodes", () => {
    expect(acc.nodeColor(n3d[3])).toBe("rgba(110,120,145,0.12)"); // hidden kind → DIM_NODE
    expect(acc.nodeColor(n3d[1])).toBe("#a1a1a1"); // actor colour
    expect(acc.nodeColor(n3d[4])).toBe("#8a95a8"); // unknown kind → FALLBACK
  });

  it("sizes selected / domain / plain nodes", () => {
    expect(acc.nodeVal(n3d[0])).toBe(13); // selected
    expect(acc.nodeVal(n3d[2])).toBe(9); // domain
    expect(acc.nodeVal(n3d[1])).toBe(3.5); // plain
  });

  it("labels a node with kind + stratum", () => {
    expect(acc.nodeLabel(n3d[0])).toContain("Alice");
    expect(acc.nodeLabel(n3d[0])).toContain("Generics");
  });

  it("colours links: solid / dimmed-endpoint / hidden-connector / missing-endpoint / inferred", () => {
    expect(acc.linkColor(mkLink("a", "b", "owns", false))).toBe("#5A6B8C"); // solid
    expect(acc.linkColor(mkLink("a", "h", "owns", false))).toBe("rgba(110,120,145,0.05)"); // end dimmed
    expect(acc.linkColor(mkLink("a", "b", "serving", false))).toBe(
      "rgba(110,120,145,0.05)",
    ); // hidden connector
    expect(acc.linkColor(mkLink("zzz", "b", "owns", false))).toBe(
      "rgba(110,120,145,0.05)",
    ); // missing endpoint
    expect(acc.linkColor(mkLink("a", "b", "owns", true))).toBe("rgba(167,139,250,0.55)"); // inferred
  });

  it("widths links: dimmed / selected-adjacent / inferred / default", () => {
    expect(acc.linkWidth(mkLink("a", "h", "owns", false))).toBeCloseTo(0.4); // dimmed endpoint
    expect(acc.linkWidth(mkLink("a", "b", "owns", false))).toBeCloseTo(2.6); // touches selection
    expect(acc.linkWidth(mkLink("b", "d", "owns", true))).toBeCloseTo(1); // inferred
    expect(acc.linkWidth(mkLink("b", "d", "owns", false))).toBeCloseTo(1.2); // default weight
  });

  it("lights particles on selection + reasoner links only", () => {
    expect(acc.linkParticles(mkLink("a", "b", "owns", false))).toBe(4); // selection
    expect(acc.linkParticles(mkLink("b", "d", "owns", true))).toBe(3); // inferred
    expect(acc.linkParticles(mkLink("b", "d", "owns", false))).toBe(0); // resting
    expect(acc.linkParticles(mkLink("a", "h", "owns", false))).toBe(0); // dimmed
  });

  it("labels links: inferred prefix / known / raw connector", () => {
    expect(acc.linkLabel(mkLink("a", "b", "owns", true))).toBe("⊨ owns");
    expect(acc.linkLabel(mkLink("a", "b", "owns", false))).toBe("Owns");
    expect(acc.linkLabel(mkLink("a", "b", "nope", false))).toBe("nope");
  });
});

describe("strata3DLayout", () => {
  const nodes: CanvasNode[] = [
    { id: "a", kind: "actor", name: "Alice", x: 620, y: 400 }, // generics
    { id: "t", kind: "task", name: "Make drink", x: 300, y: 200 }, // triggers
    { id: "x", kind: "unmapped", name: "Loose", x: 100, y: 100 }, // unknown kind → stratum ""
  ];
  const edges: CanvasEdge[] = [{ source: "a", target: "t", connector: "owns" }];
  const inferredEdges: CanvasEdge[] = [
    { source: "a", target: "t", connector: "relates" },
  ];

  it("lifts nodes onto stratum planes and carries edges", () => {
    const out = strata3DLayout({ nodes, edges, kinds, showInferred: false });
    expect(out.nodes).toHaveLength(3);
    const alice = out.nodes.find((n) => n.id === "a");
    expect(alice?.y).toBe(210); // generics plane
    expect(alice?.fx).toBe(alice?.x); // fixed position mirrors computed
    expect(out.nodes.find((n) => n.id === "x")?.stratum).toBe(""); // unknown kind
    expect(out.links).toHaveLength(1); // no inferred
    expect(out.links[0]?.inferred).toBe(false);
  });

  it("appends inferred links only when asked", () => {
    const out = strata3DLayout({
      nodes,
      edges,
      kinds,
      inferredEdges,
      showInferred: true,
    });
    expect(out.links).toHaveLength(2);
    expect(out.links.some((l) => l.inferred)).toBe(true);
  });
});
