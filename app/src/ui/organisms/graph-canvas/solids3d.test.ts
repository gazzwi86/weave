import { Group, Line, Sprite } from "three";
import { describe, expect, it, vi } from "vitest";

import type { KindMeta, StratumMeta } from "./model";
import {
  buildShelfOverlay,
  disposeShelfOverlay,
  disposeSolidCaches,
  solidFor,
  solidNodeObject,
} from "./solids3d";

// SpriteText needs a 2D canvas jsdom doesn't have; a Sprite stand-in with a
// `text` property keeps the label branches (attach, reuse, dispose) coverable.
vi.mock("three-spritetext", () => ({
  default: class FakeSpriteText extends Sprite {
    text: string;
    constructor(text: string) {
      super();
      this.text = text;
    }
  },
}));

const kind = (stratum: string, solid?: string): KindMeta => ({
  label: "Kind",
  stratum,
  color: "#a78bfa",
  shape: "circle",
  solid,
});

describe("solidFor", () => {
  it("prefers the kind's declared solid", () => {
    expect(solidFor({ solid: "octa" })).toBe("octa");
  });

  it("falls back to the uniform default for stale rows missing `solid`", () => {
    expect(solidFor({})).toBe("cube");
    expect(solidFor({ solid: "blob" })).toBe("cube"); // invalid declared
    expect(solidFor()).toBe("cube"); // no meta at all
  });
});

describe("solidNodeObject", () => {
  it("bakes solid, colour and lit opacity into the mesh", () => {
    const mesh = solidNodeObject({
      kind: "service",
      name: "Payments API",
      meta: kind("technology", "cylinder"),
      dimmed: false,
      selected: false,
    });
    expect(mesh.geometry.type).toBe("CylinderGeometry");
    expect(mesh.material.opacity).toBeCloseTo(0.95);
    expect(mesh.scale.x).toBe(1);
  });

  it("dims via opacity and scales the selection over the domain bump", () => {
    const dimmed = solidNodeObject({
      kind: "domain",
      name: "Admin",
      meta: kind("generics", "icosa"),
      dimmed: true,
      selected: false,
    });
    expect(dimmed.material.opacity).toBeCloseTo(0.12);
    expect(dimmed.scale.x).toBeCloseTo(1.45); // domain bump
    const selected = solidNodeObject({
      kind: "domain",
      name: "Admin",
      meta: kind("generics", "icosa"),
      dimmed: false,
      selected: true,
    });
    expect(selected.scale.x).toBeCloseTo(1.8); // selection wins
  });
});

describe("buildShelfOverlay", () => {
  const kinds: Record<string, KindMeta> = {
    actor: kind("generics", "sphere"),
    domain: kind("generics", "icosa"),
    task: kind("triggers", "cube"),
  };
  const strata: Record<string, StratumMeta> = {
    generics: { label: "Generics", color: "var(--color-stratum-generics)" },
    triggers: { label: "Triggers", color: "#fbbf24" },
  };

  it("builds one rail group per kind at its shelf y", () => {
    const overlay = buildShelfOverlay({ kinds, strata });
    const railGroups = overlay.children.filter((c) => c instanceof Group);
    expect(railGroups).toHaveLength(3);
    expect(railGroups.map((g) => g.position.y).sort((a, b) => b - a)).toEqual([
      268, 242, 85,
    ]);
    // Rails only — no filled planes, no grids.
    for (const g of railGroups) {
      expect(g.children.some((c) => c instanceof Line)).toBe(true);
      expect(g.children.some((c) => c.type === "Mesh")).toBe(false);
    }
  });

  it("routes CSS var colours through the resolver", () => {
    const seen: string[] = [];
    buildShelfOverlay({
      kinds,
      strata,
      resolveColor: (color) => {
        seen.push(color);
        return "#123456";
      },
    });
    expect(seen).toContain("var(--color-stratum-generics)");
    expect(seen).toContain("#a78bfa");
  });

  it("disposeShelfOverlay detaches the overlay and disposes rail resources", () => {
    const overlay = buildShelfOverlay({ kinds, strata });
    const parent = new Group();
    parent.add(overlay);
    const line = overlay.children
      .filter((c) => c instanceof Group)
      .flatMap((g) => g.children)
      .find((c) => c instanceof Line) as Line;
    const disposed = vi.fn();
    (line.material as { dispose: () => void }).dispose = disposed;
    disposeShelfOverlay(overlay);
    expect(parent.children).toHaveLength(0);
    expect(disposed).toHaveBeenCalled();
  });
});

describe("selection label + shared caches", () => {
  const args = (name: string, selected = true) =>
    ({
      kind: "actor",
      name,
      meta: kind("generics", "sphere"),
      dimmed: false,
      selected,
    }) as const;

  it("the selected node carries one reused label sprite, moved not disposed", () => {
    const first = solidNodeObject(args("Barista"));
    const label = first.children.find((c) => c instanceof Sprite);
    expect(label).toBeDefined();
    expect((label as Sprite & { text: string }).text).toBe("Barista");
    // Selection moves: the same sprite is reparented with new text, never disposed.
    const second = solidNodeObject(args("Chef"));
    const moved = second.children.find((c) => c instanceof Sprite);
    expect(moved).toBe(label);
    expect((moved as Sprite & { text: string }).text).toBe("Chef");
    expect(first.children).not.toContain(label);
  });

  it("meshes of the same colour share one material until caches are disposed", () => {
    const a = solidNodeObject(args("A", false));
    const b = solidNodeObject(args("B", false));
    expect(a.material).toBe(b.material);
    disposeSolidCaches();
    const c = solidNodeObject(args("C", false));
    expect(c.material).not.toBe(a.material);
    disposeSolidCaches(); // idempotent — nothing left to free
  });
});
