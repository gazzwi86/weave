import { describe, expect, it, vi } from "vitest";

import { resolvePaletteSelection, type PaletteActions } from "./paletteSelection";

/**
 * resolvePaletteSelection is the id to route table every command palette
 * selection goes through (WorkspaceChrome's `onPaletteSelect`) — one case per
 * id prefix paletteItems.ts can produce, so a new row type can't silently
 * fall through to a no-op.
 */

function stubActions(): PaletteActions & {
  pushed: string[];
} {
  const pushed: string[] = [];
  return {
    pushed,
    push: (href) => pushed.push(href),
    openNewProposal: vi.fn(),
    openNewEntity: vi.fn(),
    openNewRelationship: vi.fn(),
    openNewType: vi.fn(),
    openNewRule: vi.fn(),
    openNewTerm: vi.fn(),
  };
}

describe("resolvePaletteSelection", () => {
  it.each([
    ["page:/overview", "/overview"],
    ["entity:cmp-square", "/explore?select=cmp-square"],
    ["entity-page:cmp-square", "/entities?selected=cmp-square"],
    ["kind:driver", "/explore?isolateKind=driver"],
    ["kind-page:driver", "/types?select=driver"],
    ["stratum:technology", "/explore?stratum=technology"],
    ["wiki:domains/kitchen/food-safety", "/wiki?page=domains%2Fkitchen%2Ffood-safety"],
    [
      "ask:what does square pos serve?",
      "/explore?ask=what%20does%20square%20pos%20serve%3F",
    ],
  ])("%s pushes %s", (id, route) => {
    const actions = stubActions();
    resolvePaletteSelection(id, actions);
    expect(actions.pushed).toEqual([route]);
  });

  it("action: dispatches the matching opener, no push", () => {
    const actions = stubActions();
    resolvePaletteSelection("action:new-entity", actions);
    expect(actions.openNewEntity).toHaveBeenCalledTimes(1);
    expect(actions.pushed).toEqual([]);
  });

  it.each(["action:not-a-real-action", "mystery:whatever"])(
    "an unrecognised id (%s) is a no-op",
    (id) => {
      const actions = stubActions();
      resolvePaletteSelection(id, actions);
      expect(actions.pushed).toEqual([]);
    },
  );
});
