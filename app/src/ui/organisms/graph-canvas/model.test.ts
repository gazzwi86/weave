import { describe, expect, it } from "vitest";

import { kindShelves, node3DDimmed, SHELF_GAP, type KindMeta } from "./model";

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

describe("node3DDimmed — tag filter", () => {
  const base = {
    kind: "task",
    stratum: "triggers",
    id: "n1",
    hiddenKinds: [],
    stratumFocus: "all",
    spotlightIds: null,
  };

  it("no toggled tags = no tag filter", () => {
    expect(node3DDimmed({ ...base, tags: ["loyalty"], activeTags: [] })).toBe(false);
    expect(node3DDimmed({ ...base, activeTags: [] })).toBe(false);
  });

  it("match ANY: carrying one of the toggled tags keeps the node lit", () => {
    const activeTags = ["loyalty", "compliance"];
    expect(node3DDimmed({ ...base, tags: ["compliance"], activeTags })).toBe(false);
    expect(node3DDimmed({ ...base, tags: ["back-office"], activeTags })).toBe(true);
    expect(node3DDimmed({ ...base, activeTags })).toBe(true); // untagged
  });
});
