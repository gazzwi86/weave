// @vitest-environment node
/**
 * DB-free unit tests for the insight_run/insight_card store — nothing else
 * exercises this file (the route tests mock it), so it was 0%/9% before this.
 * `recordActivity` is mocked (its own tests live in ../store/provenance.test.ts).
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

const recordActivity = vi.hoisted(() => vi.fn(() => Promise.resolve({})));
vi.mock("../store/provenance", () => ({ recordActivity }));

const { startRun, finishRun, latestRun, runRequestedBy } = await import("./store");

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

describe("startRun", () => {
  it("inserts a running row for the requester and returns its minted id", async () => {
    const x = fakeExecutor();
    const id = await startRun("Rod Sampera", x);
    expect(typeof id).toBe("string");
    expect(id.length).toBeGreaterThan(0);
    const [sql, params] = (x.query as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      unknown[],
    ];
    expect(sql).toContain("INSERT INTO insight_run");
    expect(params).toEqual([id, "Rod Sampera"]);
  });
});

describe("finishRun", () => {
  it("writes one insight_card row per card, marks the run finished, and records the activity", async () => {
    const x = fakeExecutor([
      ["UPDATE insight_run", () => ({ rows: [{ requested_by: "Rod Sampera" }] })],
    ]);
    const card = {
      kind: "new-entity" as const,
      title: "Missing supplier",
      rationale: "r",
      citations: [],
      change: null,
    };
    await finishRun("run-1", "done", [card], null, x);

    const calls = (x.query as ReturnType<typeof vi.fn>).mock.calls as [
      string,
      unknown[],
    ][];
    expect(
      calls.filter(([sql]) => sql.includes("INSERT INTO insight_card")),
    ).toHaveLength(1);
    expect(recordActivity).toHaveBeenCalledWith(
      x,
      expect.objectContaining({
        actorId: "Weave agent",
        activity: "ai",
        target: "urn:weave:insight-run:run-1",
        onBehalfOf: "Rod Sampera",
        label: "Insights run produced 1 advisory card(s)",
      }),
    );
  });

  it("writes no card rows for a degraded run with no cards", async () => {
    const x = fakeExecutor([
      ["UPDATE insight_run", () => ({ rows: [{ requested_by: "Rod Sampera" }] })],
    ]);
    await finishRun("run-2", "degraded", [], "No model key is connected.", x);
    const calls = (x.query as ReturnType<typeof vi.fn>).mock.calls as [
      string,
      unknown[],
    ][];
    expect(calls.some(([sql]) => sql.includes("INSERT INTO insight_card"))).toBe(false);
    const update = calls.find(([sql]) => sql.includes("UPDATE insight_run"));
    expect(update?.[1]).toEqual(["run-2", "degraded", "No model key is connected."]);
    expect(recordActivity).toHaveBeenCalled();
  });

  it("skips recording an activity when the run row has vanished", async () => {
    recordActivity.mockClear();
    const x = fakeExecutor([["UPDATE insight_run", () => ({ rows: [] })]]);
    await finishRun("run-gone", "done", [], null, x);
    expect(recordActivity).not.toHaveBeenCalled();
  });
});

describe("latestRun", () => {
  it("returns the most recent run row", async () => {
    const row = { id: "run-1", status: "done" };
    const x = fakeExecutor([["ORDER BY r.started_at DESC", () => ({ rows: [row] })]]);
    await expect(latestRun(x)).resolves.toBe(row);
  });

  it("returns null before any run has been recorded", async () => {
    const x = fakeExecutor();
    await expect(latestRun(x)).resolves.toBeNull();
  });
});

describe("runRequestedBy", () => {
  it("returns the name that queued the run", async () => {
    const x = fakeExecutor([
      [
        "SELECT requested_by FROM insight_run",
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
