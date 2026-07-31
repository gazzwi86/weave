// @vitest-environment node
/**
 * DB-free unit tests for `wikiList`/`wikiPage` — nothing exercised the real
 * implementation before this file. Covers wikiList's `types` merge and
 * wikiPage's found/not-found (`rows[0]?.page ?? null`) branch.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

import { wikiList, wikiPage } from "./wiki";

function fakeExecutor(rows: unknown[]): Executor {
  return { query: vi.fn(() => Promise.resolve({ rows })) } as unknown as Executor;
}

describe("wikiList", () => {
  it("merges the static type list with the queried sections/pages slice", async () => {
    const slice = { sections: { policy: "Policy" }, pages: [{ id: "p1" }] };
    const x = fakeExecutor([{ slice }]);
    const result = await wikiList(x);
    expect(result.sections).toEqual(slice.sections);
    expect(result.pages).toEqual(slice.pages);
    expect(result.types.length).toBeGreaterThan(0);
  });
});

describe("wikiPage", () => {
  it("returns null when no page lives at that path", async () => {
    const x = fakeExecutor([]);
    await expect(wikiPage("nope", x)).resolves.toBeNull();
  });

  it("returns the page when one matches", async () => {
    const page = { id: "p1", title: "Roasting", body: ["para"] };
    const x = fakeExecutor([{ page }]);
    await expect(wikiPage("p1", x)).resolves.toEqual(page);
  });
});
