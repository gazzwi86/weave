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
// `runRequestedBy` is the run's queuer, which suggestCards turns into the
// principal both the model's graph tools run as and the ledger row (0032)
// attributes the call to. Mocked here for the same reason as the rest: this
// suite is about the done/degraded branch, not about reading a row.
const runRequestedBy = vi.hoisted(() => vi.fn(() => Promise.resolve("Ilse Beek")));
vi.mock("./store", () => ({ finishRun, runRequestedBy }));

const registerJobHandler = vi.hoisted(() => vi.fn());
vi.mock("../jobs/boss", () => ({ registerJobHandler }));

const { runInsights } = await import("./job");

describe("runInsights", () => {
  it("finishes 'done' with the cards the model produced", async () => {
    suggestCards.mockResolvedValueOnce([{ kind: "structure", title: "t" }]);
    await runInsights("run-1");
    expect(finishRun).toHaveBeenCalledWith(
      "run-1",
      "done",
      [{ kind: "structure", title: "t" }],
      null,
    );
  });

  it("passes the run's queuer through to suggestCards for attribution", async () => {
    suggestCards.mockResolvedValueOnce([]);
    await runInsights("run-5");
    expect(suggestCards).toHaveBeenCalledWith(undefined, "Ilse Beek");
  });

  it("finishes 'degraded' with an empty list and the reason suggestCards gave", async () => {
    suggestCards.mockResolvedValueOnce({ reason: "No model key is connected." });
    await runInsights("run-2");
    expect(finishRun).toHaveBeenCalledWith(
      "run-2",
      "degraded",
      [],
      "No model key is connected.",
    );
  });
});

describe("an unexpected failure", () => {
  it("marks the run degraded with a generic reason (never leaves it 'running' forever) and rethrows for pg-boss", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const boom = new Error('relation "insight_run" does not exist');
    suggestCards.mockRejectedValueOnce(boom);
    await expect(runInsights("run-4")).rejects.toThrow(boom);
    expect(finishRun).toHaveBeenCalledWith(
      "run-4",
      "degraded",
      [],
      "The run failed unexpectedly. Check the server logs.",
    );
    spy.mockRestore();
  });
});

describe("the registered job handler", () => {
  it("registers under the insights.suggest queue and runs the job's runId", async () => {
    expect(registerJobHandler).toHaveBeenCalledWith(
      "insights.suggest",
      expect.any(Function),
    );
    suggestCards.mockResolvedValueOnce({ reason: "No model key is connected." });
    const handler = registerJobHandler.mock.calls[0][1] as (
      data: unknown,
    ) => Promise<void>;
    await handler({ runId: "run-3" });
    expect(finishRun).toHaveBeenCalledWith(
      "run-3",
      "degraded",
      [],
      "No model key is connected.",
    );
  });
});
