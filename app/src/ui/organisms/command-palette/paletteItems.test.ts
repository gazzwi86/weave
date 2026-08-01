import { describe, expect, it } from "vitest";

import type { GraphNode, StratumId } from "@/lib/schemas/graph";
import type { WikiPageMeta } from "@/lib/schemas/wiki";

import {
  entityPaletteItems,
  kindPaletteItems,
  STATIC_ACTION_ITEMS,
  STATIC_PAGE_ITEMS,
  stratumPaletteItems,
  wikiPaletteItems,
} from "./paletteItems";

describe("STATIC_PAGE_ITEMS / STATIC_ACTION_ITEMS", () => {
  it("every page item routes and groups under Pages", () => {
    expect(STATIC_PAGE_ITEMS.length).toBeGreaterThan(0);
    for (const item of STATIC_PAGE_ITEMS) {
      expect(item.group).toBe("Pages");
      expect(item.id.startsWith("page:/")).toBe(true);
    }
  });

  it("the New menu's six create actions, in Topbar order", () => {
    expect(STATIC_ACTION_ITEMS.map((i) => i.id)).toEqual([
      "action:new-proposal",
      "action:new-entity",
      "action:new-relationship",
      "action:new-type",
      "action:new-rule",
      "action:new-term",
    ]);
    for (const item of STATIC_ACTION_ITEMS) expect(item.group).toBe("Actions");
  });
});

describe("entityPaletteItems", () => {
  it("maps a node to two search-only Entities rows — one per destination", () => {
    const nodes = [
      { id: "n1", name: "Espresso Machine", kind: "asset" } as unknown as GraphNode,
    ];
    const kinds = { asset: { label: "Asset", color: "var(--x)" } } as never;
    const [explore, page] = entityPaletteItems(nodes, kinds);
    expect(explore).toMatchObject({
      id: "entity:n1",
      group: "Entities",
      name: "Espresso Machine — in Explore",
      type: "Asset",
      dotColor: "var(--x)",
      searchOnly: true,
    });
    expect(page).toMatchObject({
      id: "entity-page:n1",
      group: "Entities",
      name: "Espresso Machine — in Entities",
      type: "Asset",
      dotColor: "var(--x)",
      searchOnly: true,
    });
  });

  it("falls back to the raw kind id when the kind isn't in the map", () => {
    const nodes = [{ id: "n2", name: "Orphan", kind: "mystery" } as unknown as GraphNode];
    const [explore, page] = entityPaletteItems(nodes, {});
    expect(explore.type).toBe("mystery");
    expect(page.type).toBe("mystery");
  });
});

describe("kindPaletteItems", () => {
  it("maps a kind to two search-only Types rows — one per destination", () => {
    const kinds = { driver: { label: "Drivers", color: "#f00" } } as never;
    const [explore, page] = kindPaletteItems(kinds);
    expect(explore).toMatchObject({
      id: "kind:driver",
      group: "Types",
      name: "Drivers — in Explore",
      dotColor: "#f00",
      searchOnly: true,
    });
    expect(page).toMatchObject({
      id: "kind-page:driver",
      group: "Types",
      name: "Drivers — in Types",
      dotColor: "#f00",
      searchOnly: true,
    });
  });
});

describe("stratumPaletteItems", () => {
  it("maps a stratum to a single search-only Strata row", () => {
    const strata = { triggers: { label: "Triggers" } } as Partial<
      Record<StratumId, { label: string }>
    >;
    const [item] = stratumPaletteItems(strata);
    expect(item).toMatchObject({
      id: "stratum:triggers",
      group: "Strata",
      name: "Triggers — in Explore",
      searchOnly: true,
    });
  });
});

describe("wikiPaletteItems", () => {
  it("maps a wiki page to a search-only Wiki row", () => {
    const pages = [{ id: "w1", title: "Cupping notes" } as WikiPageMeta];
    const [item] = wikiPaletteItems(pages);
    expect(item).toMatchObject({
      id: "wiki:w1",
      group: "Wiki",
      name: "Cupping notes",
      type: "Wiki",
      searchOnly: true,
    });
  });
});
