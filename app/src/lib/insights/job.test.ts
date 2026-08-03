// @vitest-environment node
/**
 * DB-free unit tests for the `insights.suggest` job handler — 0% before this,
 * nothing else imports job.ts. `suggestCards`/`finishRun` are mocked (their own
 * tests cover the model call and the writes); this exercises only the
 * done/degraded branch job.ts itself decides, plus that it registers under the
 * queue name the boss dispatches by.
 */
import { describe, expect, it, vi } from "vitest";

const suggestCards = vi.hoisted(() => vi.fn());
vi.mock("./suggest", () => ({ suggestCards }));

const finishRun = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("./store", () => ({ finishRun }));

const registerJobHandler = vi.hoisted(() => vi.fn());
vi.mock("../jobs/boss", () => ({ registerJobHandler }));

const { runInsights } = await import("./job");

describe("runInsights", () => {
  it("finishes 'done' with the cards the model produced", async () => {
    suggestCards.mockResolvedValueOnce([{ kind: "structure", title: "t" }]);
    await runInsights("run-1");
    expect(finishRun).toHaveBeenCalledWith("run-1", "done", [
      { kind: "structure", title: "t" },
    ]);
  });

  it("finishes 'degraded' with an empty list when there is no model key", async () => {
    suggestCards.mockResolvedValueOnce(null);
    await runInsights("run-2");
    expect(finishRun).toHaveBeenCalledWith("run-2", "degraded", []);
  });
});

describe("an unexpected failure", () => {
  it("marks the run degraded (never leaves it 'running' forever) and rethrows for pg-boss", async () => {
    const boom = new Error("ModelUnavailableError: did not answer within 120000ms");
    suggestCards.mockRejectedValueOnce(boom);
    await expect(runInsights("run-4")).rejects.toThrow(boom);
    expect(finishRun).toHaveBeenCalledWith("run-4", "degraded", []);
  });
});

describe("the registered job handler", () => {
  it("registers under the insights.suggest queue and runs the job's runId", async () => {
    expect(registerJobHandler).toHaveBeenCalledWith(
      "insights.suggest",
      expect.any(Function),
    );
    suggestCards.mockResolvedValueOnce(null);
    const handler = registerJobHandler.mock.calls[0][1] as (
      data: unknown,
    ) => Promise<void>;
    await handler({ runId: "run-3" });
    expect(finishRun).toHaveBeenCalledWith("run-3", "degraded", []);
  });
});
