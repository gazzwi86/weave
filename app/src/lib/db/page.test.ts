// @vitest-environment node
/**
 * DB-free unit tests for `queryPage` — 0% before this file. Covers the LIMIT/OFFSET
 * wrapping, the total-from-window-count read, and the documented no-rows-past-the-end
 * branch (total reports 0 rather than the real count).
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "./pool";

import { queryPage } from "./page";

describe("queryPage", () => {
  it("wraps the given sql, appends LIMIT/OFFSET params, and strips total_count from each row", async () => {
    const query = vi.fn().mockResolvedValueOnce({
      rows: [
        { id: "a", total_count: "42" },
        { id: "b", total_count: "42" },
      ],
    });
    const x = { query } as unknown as Executor;
    const result = await queryPage<{ id: string }>(
      x,
      "SELECT id FROM widget WHERE owner = $1 ORDER BY id",
      ["me"],
      { limit: 2, offset: 0 },
    );
    expect(result).toEqual({ total: 42, rows: [{ id: "a" }, { id: "b" }] });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("count(*) OVER()"), [
      "me",
      2,
      0,
    ]);
    const [sql] = query.mock.calls[0] as [string];
    expect(sql).toContain("LIMIT $2 OFFSET $3");
  });

  it("reports total 0 for an offset past the end, rather than the real count", async () => {
    const query = vi.fn().mockResolvedValueOnce({ rows: [] });
    const x = { query } as unknown as Executor;
    const result = await queryPage<{ id: string }>(
      x,
      "SELECT id FROM widget ORDER BY id",
      [],
      { limit: 10, offset: 9999 },
    );
    expect(result).toEqual({ total: 0, rows: [] });
  });
});
