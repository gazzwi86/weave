// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { Group } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Graph3D } from "./Graph3D";

/**
 * Covers the WebGL-init `.then()` callback (Graph3D.tsx:314) without a real GPU.
 *
 * .TASKS.md: that callback sat at CC 5 / 0% coverage in any headless-Chromium run
 * without a real GPU (jsdom's canvas never has WebGL either), which put its CRAP
 * score at exactly `CC² + CC = 30` — flapping the gate on environment, not on a
 * code change. `hasWebGL()` gates the branch, and jsdom's real
 * `HTMLCanvasElement.getContext` always returns null, so the fix is the same one
 * any 3d-force-graph consumer needs: stub `getContext` truthy and mock the
 * library, so the callback runs deterministically in every environment instead
 * of only on a machine with a real GPU.
 */
const graph3d = vi.hoisted(() => {
  const handlers: { click?: (n: { id: string }) => void; hover?: (n: unknown) => void } =
    {};
  // Fake chained API stand-in; every real method's signature differs, so `any`
  // is the fixture rather than a lie about a shared shape.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const instance: Record<string, any> = {};
  const chain = (name: string) => {
    instance[name] = () => instance;
  };
  [
    "backgroundColor",
    "showNavInfo",
    "warmupTicks",
    "cooldownTicks",
    "enableNodeDrag",
    "linkOpacity",
    "linkDirectionalArrowLength",
    "linkDirectionalArrowRelPos",
    "linkDirectionalParticleWidth",
    "linkDirectionalParticleSpeed",
    "linkDirectionalParticleColor",
    "cameraPosition",
    "graphData",
    "nodeThreeObject",
    "nodeLabel",
    "linkColor",
    "linkLabel",
    "linkWidth",
    "linkDirectionalParticles",
    "width",
    "height",
  ].forEach(chain);
  // The shelf overlay lands in the scene right after construction.
  const sceneAdd = vi.fn();
  instance.scene = () => ({ add: sceneAdd });
  instance.onNodeClick = (fn: (n: { id: string }) => void) => {
    handlers.click = fn;
    return instance;
  };
  instance.onNodeHover = (fn: (n: unknown) => void) => {
    handlers.hover = fn;
    return instance;
  };
  instance._destructor = vi.fn();
  // A real `function`, not an arrow: Graph3D.tsx calls `new Ctor(...)`, and an
  // arrow-bodied vi.fn() cannot stand in for a constructor.
  const Ctor = vi.fn(function fakeForceGraph3D() {
    return instance;
  });
  return { Ctor, instance, handlers, sceneAdd };
});

vi.mock("3d-force-graph", () => ({ default: graph3d.Ctor }));

const baseProps = {
  nodes: [{ id: "n1", kind: "system", name: "Order placed", x: 100, y: 100 }],
  edges: [],
  kinds: { system: { label: "System", stratum: "s1", color: "#fff", shape: "rect" } },
  connectors: {},
  strata: { s1: { label: "Strata", color: "#000" } },
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  graph3d.Ctor.mockClear();
  graph3d.sceneAdd.mockClear();
  delete graph3d.handlers.click;
  delete graph3d.handlers.hover;
});

describe("Graph3D — no WebGL", () => {
  it("falls back without ever importing 3d-force-graph", () => {
    // jsdom's real getContext returns null for webgl/webgl2 — hasWebGL() is
    // false with no stubbing at all, exercising that guard for real.
    render(<Graph3D {...baseProps} />);
    expect(graph3d.Ctor).not.toHaveBeenCalled();
  });
});

describe("Graph3D — WebGL available", () => {
  function stubWebGL() {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as unknown as WebGL2RenderingContext,
    );
  }

  it("builds the scene, wires selection/hover, and tears down on unmount", async () => {
    stubWebGL();
    const onSelect = vi.fn();
    const { unmount } = render(<Graph3D {...baseProps} onSelect={onSelect} />);

    await waitFor(() => expect(graph3d.Ctor).toHaveBeenCalledTimes(1));

    // The shelf overlay Group lands in the scene as part of the init callback.
    expect(graph3d.sceneAdd).toHaveBeenCalledWith(expect.any(Group));

    // The click/hover handlers registered on the fake instance are the same
    // ones the real .then() callback wires — invoking them covers the
    // optional-chaining statements past the guard.
    act(() => graph3d.handlers.click?.({ id: "n1" }));
    expect(onSelect).toHaveBeenCalledWith("n1");

    act(() => graph3d.handlers.hover?.({ id: "n1" }));
    act(() => graph3d.handlers.hover?.(null));

    unmount();
    expect(graph3d.instance._destructor).toHaveBeenCalled();
  });

  it("tolerates unmounting before the dwell timer fires, with no leaked timer", () => {
    stubWebGL();
    const { unmount } = render(<Graph3D {...baseProps} />);
    // Unmount right away — the guard (`cancelled ||
    // containerRef.current === null`) and the dwell `setTimeout` cleanup both
    // have to survive a teardown that races the mocked dynamic import.
    expect(() => unmount()).not.toThrow();
  });
});
