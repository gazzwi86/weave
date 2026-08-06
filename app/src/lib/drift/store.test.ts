// @vitest-environment node
/**
 * DB-free unit test for `runRequestedBy` — the rest of drift/store.ts is
 * DB-gated (drift.test.ts), but this one function is called from job.ts's
 * no-DB unit path, so it needs its own no-DB coverage.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

const { runRequestedBy } = await import("./store");

type Handler = (params: readonly unknown[]) => { rows: unknown[] };

function fakeExecutor(overrides: [string, Handler][] = []): Executor {
  const query = vi.fn((sql: string, params: unknown[] = []) => {
    for (const [needle, handler] of overrides) {
      if (sql.includes(needle)) return Promise.resolve(handler(params));
    }
    return Promise.resolve({ rows: [] });
  });
  return { query } as unknown as Executor;
}

describe("runRequestedBy", () => {
  it("returns the name that queued the run", async () => {
    const x = fakeExecutor([
      [
        "SELECT requested_by FROM drift_run",
        () => ({ rows: [{ requested_by: "Rod Sampera" }] }),
      ],
    ]);
    await expect(runRequestedBy("run-1", x)).resolves.toBe("Rod Sampera");
  });

  it("returns null once the run has vanished", async () => {
    const x = fakeExecutor();
    await expect(runRequestedBy("gone", x)).resolves.toBeNull();
  });
});
