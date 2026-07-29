import { Group, Line } from "three";
import { describe, expect, it } from "vitest";

import type { KindMeta, StratumMeta } from "./model";
import { buildShelfOverlay, solidFor, solidNodeObject } from "./solids3d";

const kind = (stratum: string, solid?: string): KindMeta => ({
  label: "Kind",
  stratum,
  color: "#a78bfa",
  shape: "circle",
  solid,
});

describe("solidFor", () => {
  it("prefers the kind's declared solid", () => {
    expect(solidFor("actor", { solid: "octa" })).toBe("octa");
  });

  it("falls back to the built-in mapping, then to sphere", () => {
    expect(solidFor("gateway", {})).toBe("octa"); // seeded mapping
    expect(solidFor("gateway", { solid: "blob" })).toBe("octa"); // invalid declared
    expect(solidFor("mystery")).toBe("sphere"); // unknown kind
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
});
