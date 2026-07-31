// @vitest-environment node
/**
 * DB-free unit tests for `activityPage` — nothing exercised the real
 * implementation before this file (route runs against the store-fixture).
 * `queryPage` is mocked (its own branch coverage lives in db/page.test.ts).
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

const queryPage = vi.hoisted(() => vi.fn());
vi.mock("../db/page", () => ({ queryPage }));

const { activityPage } = await import("./activity");

describe("activityPage", () => {
  it("pairs the paginated items with the agent registry and total", async () => {
    const item = { id: "a1", activity: "Published v14", type: "publish", agent: "Liam" };
    queryPage.mockResolvedValueOnce({ rows: [{ item }], total: 1 });
    const agents = { Liam: { initials: "LC", type: "person" } };
    const x = {
      query: vi.fn(() => Promise.resolve({ rows: [{ agents }] })),
    } as unknown as Executor;

    const result = await activityPage(
      { agent: null, type: null, from: "2026-01-01", to: "2026-12-31" },
      { limit: 20, offset: 0 },
      x,
    );

    expect(result).toEqual({ slice: { agents, items: [item] }, total: 1 });
    expect(queryPage).toHaveBeenCalledWith(
      x,
      expect.any(String),
      [null, null, "2026-01-01", "2026-12-31"],
      { limit: 20, offset: 0 },
    );
  });
});
