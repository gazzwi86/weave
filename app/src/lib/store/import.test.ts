// @vitest-environment node
/**
 * DB-free unit test for `importQueueSlice` — the route mocks this module wholesale
 * (see ../../app/api/v1/import/route.test.ts's own doc comment for why), so the
 * query this file actually issues and the shape it hands back were never exercised
 * anywhere else.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

import { importQueueSlice } from "./import";

describe("importQueueSlice", () => {
  it("runs the queue query against the given executor and returns its slice column", async () => {
    const slice = {
      items: [
        {
          proposalId: "p1",
          seq: 0,
          filename: "notes.md",
          entity: "Bidfood",
          kind: "Component",
          tag: "ADD",
          note: "n",
          reviewed: false,
          quote: "q",
          confidence: 0.5,
          status: "pending",
        },
      ],
    };
    const query = vi.fn().mockResolvedValueOnce({ rows: [{ slice }] });
    const x = { query } as unknown as Executor;
    await expect(importQueueSlice(x)).resolves.toEqual(slice);
    expect(query).toHaveBeenCalledTimes(1);
    const [sql] = query.mock.calls[0] as [string];
    expect(sql).toContain("FROM proposal_change c");
    expect(sql).toContain("c.status = 'pending'");
  });
});
