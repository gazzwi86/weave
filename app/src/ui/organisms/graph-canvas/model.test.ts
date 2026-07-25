import { describe, expect, it } from "vitest";

import {
  clampZoom,
  edgePath,
  labelOffset,
  MAX_ZOOM,
  MIN_ZOOM,
  viewBoxFor,
  visibleLabelIndices,
  type LabelBox,
} from "./model";

describe("clampZoom", () => {
  it("clamps to the mock's 0.4–3.1 range", () => {
    expect(clampZoom(0.01)).toBe(MIN_ZOOM);
    expect(clampZoom(99)).toBe(MAX_ZOOM);
    expect(clampZoom(1)).toBe(1);
    expect(MIN_ZOOM).toBeCloseTo(0.4, 1);
    expect(MAX_ZOOM).toBeCloseTo(3.1, 1);
  });
});

describe("viewBoxFor", () => {
  it("returns the full canvas at zoom 1", () => {
    expect(viewBoxFor(1)).toEqual({ x: 0, y: 0, w: 1240, h: 800 });
  });

  it("stays centred when zoomed in", () => {
    const vb = viewBoxFor(2);
    expect(vb.w).toBe(620);
    expect(vb.x + vb.w / 2).toBe(620);
    expect(vb.y + vb.h / 2).toBe(400);
  });

  it("clamps zoom-out to the mock's 3100 width", () => {
    expect(viewBoxFor(0.05).w).toBe(3100);
  });
});

describe("edgePath", () => {
  it("trims 33 clear of each glyph on a horizontal edge", () => {
    const geom = edgePath({ x: 0, y: 0 }, { x: 100, y: 0 });
    expect(geom.d.startsWith("M33 0")).toBe(true);
    expect(geom.d.endsWith("67 0")).toBe(true);
  });

  it("offsets the label along the curve normal", () => {
    const geom = edgePath({ x: 0, y: 0 }, { x: 100, y: 0 });
    expect(geom.labelX).toBe(50);
    expect(geom.labelY).toBeCloseTo(14 * 0.9);
  });

  it("survives coincident points (zero length)", () => {
    const geom = edgePath({ x: 5, y: 5 }, { x: 5, y: 5 });
    expect(geom.d).toContain("M");
    expect(Number.isNaN(geom.labelX)).toBe(false);
  });
});

describe("labelOffset", () => {
  it("keeps labels closer on wide shapes", () => {
    expect(labelOffset("roundrect")).toBe(20);
    expect(labelOffset("hexagon")).toBe(26);
  });
});

describe("visibleLabelIndices", () => {
  const box = (x: number, y: number, text = "Serving"): LabelBox => ({ x, y, text });

  it("culls labels that would overlap an already-placed one", () => {
    // Two labels on the same spot — only the first survives at normal zoom.
    const shown = visibleLabelIndices({
      boxes: [box(100, 100), box(102, 100)],
      priority: new Set(),
      zoom: 1,
    });
    expect(shown.has(0)).toBe(true);
    expect(shown.has(1)).toBe(false);
  });

  it("keeps well-separated labels", () => {
    const shown = visibleLabelIndices({
      boxes: [box(100, 100), box(400, 400)],
      priority: new Set(),
      zoom: 1,
    });
    expect(shown.size).toBe(2);
  });

  it("always keeps priority labels even when overlapping", () => {
    const shown = visibleLabelIndices({
      boxes: [box(100, 100), box(101, 100)],
      priority: new Set([0, 1]),
      zoom: 1,
    });
    expect(shown.has(0) && shown.has(1)).toBe(true);
  });

  it("shows only priority labels at low zoom", () => {
    const shown = visibleLabelIndices({
      boxes: [box(100, 100), box(400, 400)],
      priority: new Set([1]),
      zoom: 0.5,
    });
    expect([...shown]).toEqual([1]);
  });
});
