import { describe, expect, it } from "vitest";

import { filterPalette, paletteGroups, type PaletteItem } from "./CommandPalette";

const ITEMS: readonly PaletteItem[] = [
  { id: "p1", group: "Pages", name: "Overview", type: "Constitution" },
  { id: "p2", group: "Pages", name: "Glossary", type: "Constitution" },
  { id: "a1", group: "Actions", name: "New term", type: "Create" },
  {
    id: "e1",
    group: "Entities",
    name: "PCI-DSS compliance",
    type: "Driver",
    searchOnly: true,
  },
];

describe("filterPalette", () => {
  it("hides search-only items when the query is blank", () => {
    expect(filterPalette(ITEMS, "").map((i) => i.id)).toEqual(["p1", "p2", "a1"]);
    expect(filterPalette(ITEMS, "   ").map((i) => i.id)).toEqual(["p1", "p2", "a1"]);
  });

  it("matches name case-insensitively, including search-only items", () => {
    expect(filterPalette(ITEMS, "pci").map((i) => i.id)).toEqual(["e1"]);
    expect(filterPalette(ITEMS, "GLOSS").map((i) => i.id)).toEqual(["p2"]);
  });

  it("matches the type column too (mock behaviour)", () => {
    expect(filterPalette(ITEMS, "create").map((i) => i.id)).toEqual(["a1"]);
    expect(filterPalette(ITEMS, "constitution").map((i) => i.id)).toEqual(["p1", "p2"]);
  });

  it("returns nothing on no match", () => {
    expect(filterPalette(ITEMS, "zzz")).toEqual([]);
  });

  it("fuzzy-matches an in-order subsequence, ranked below substring matches", () => {
    // "ovw" is a subsequence of "Overview" (O-v-w) but not a substring.
    expect(filterPalette(ITEMS, "ovw").map((i) => i.id)).toEqual(["p1"]);
  });

  it("ranks substring matches ahead of subsequence-only matches", () => {
    const items: readonly PaletteItem[] = [
      { id: "sub", group: "Actions", name: "New term", type: "Create" },
      // "nt" is a substring of neither name/type here, but a subsequence of
      // "New term" (N-...-t).
      { id: "subseq", group: "Actions", name: "Neat", type: "Create" },
    ];
    expect(filterPalette(items, "nt").map((i) => i.id)).toEqual(["subseq", "sub"]);
  });
});

describe("paletteGroups", () => {
  it("keeps first-seen group order without duplicates", () => {
    expect(paletteGroups(ITEMS)).toEqual(["Pages", "Actions", "Entities"]);
    expect(paletteGroups([])).toEqual([]);
  });
});
