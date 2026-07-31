import { describe, expect, it } from "vitest";

import type { GraphNode } from "@/lib/schemas/graph";
import type { WikiPageMeta } from "@/lib/schemas/wiki";

import {
  entityPaletteItems,
  STATIC_ACTION_ITEMS,
  STATIC_PAGE_ITEMS,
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
  it("maps a node to a search-only Entities row carrying its kind's label/color", () => {
    const nodes = [
      { id: "n1", name: "Espresso Machine", kind: "asset" } as unknown as GraphNode,
    ];
    const kinds = { asset: { label: "Asset", color: "var(--x)" } } as never;
    const [item] = entityPaletteItems(nodes, kinds);
    expect(item).toMatchObject({
      id: "entity:n1",
      group: "Entities",
      name: "Espresso Machine",
      type: "Asset",
      dotColor: "var(--x)",
      searchOnly: true,
    });
  });

  it("falls back to the raw kind id when the kind isn't in the map", () => {
    const nodes = [{ id: "n2", name: "Orphan", kind: "mystery" } as unknown as GraphNode];
    const [item] = entityPaletteItems(nodes, {});
    expect(item.type).toBe("mystery");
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
