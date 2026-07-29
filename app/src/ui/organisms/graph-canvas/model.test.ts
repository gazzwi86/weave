import { describe, expect, it } from "vitest";

import { kindShelves, SHELF_GAP, type KindMeta } from "./model";

const kind = (stratum: string): KindMeta => ({
  label: "Kind",
  stratum,
  color: "#fff",
  shape: "circle",
});

describe("kindShelves", () => {
  it("centres each stratum's kinds on the band, one shelf per kind", () => {
    const shelves = kindShelves({
      domain: kind("generics"),
      capability: kind("generics"),
      actor: kind("generics"),
      event: kind("triggers"),
    });
    const y = new Map(shelves.map((s) => [s.kind, s.y]));
    // Three generics kinds around centre 255, schema order top-down, 26 apart.
    expect(y.get("domain")).toBe(255 + SHELF_GAP);
    expect(y.get("capability")).toBe(255);
    expect(y.get("actor")).toBe(255 - SHELF_GAP);
    // A lone kind sits exactly on its stratum centre.
    expect(y.get("event")).toBe(85);
  });

  it("puts an unknown stratum's shelf at the origin", () => {
    expect(kindShelves({ loose: kind("nowhere") })[0].y).toBe(0);
  });
});
