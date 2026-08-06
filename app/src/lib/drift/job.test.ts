// @vitest-environment node
/**
 * DB-free unit tests for the `drift.detect` job handler — mirrors
 * insights/job.test.ts's shape: the three mechanical checks, `checkContradictions`
 * and `finishRun` are all mocked (their own tests cover the real work), so this
 * exercises only the done/degraded branch job.ts itself decides, that it
 * registers under the queue name the boss dispatches by, and — the bug this
 * suite was added for — that a run never gets orphaned at 'running' when
 * something throws before the write.
 */
import { describe, expect, it, vi } from "vitest";

const checkStale = vi.hoisted(() => vi.fn(() => Promise.resolve([])));
const checkOrphanedTerms = vi.hoisted(() => vi.fn(() => Promise.resolve([])));
const checkNoDescription = vi.hoisted(() => vi.fn(() => Promise.resolve([])));
vi.mock("./checks", () => ({ checkStale, checkOrphanedTerms, checkNoDescription }));

const checkContradictions = vi.hoisted(() => vi.fn());
vi.mock("./contradictions", () => ({ checkContradictions }));

const finishRun = vi.hoisted(() => vi.fn(() => Promise.resolve()));
// `runRequestedBy` is the run's queuer, which checkContradictions turns into
// the principal both the model's graph tools run as and the ledger row (0032)
// attributes the call to. Mocked for the same reason as the rest of this suite.
const runRequestedBy = vi.hoisted(() => vi.fn(() => Promise.resolve("Ilse Beek")));
vi.mock("./store", () => ({ finishRun, runRequestedBy }));

const registerJobHandler = vi.hoisted(() => vi.fn());
vi.mock("../jobs/boss", () => ({ registerJobHandler }));

const { runDrift } = await import("./job");

describe("runDrift", () => {
  it("finishes 'done' with the mechanical findings plus contradictions", async () => {
    checkContradictions.mockResolvedValueOnce([{ kind: "contradiction", detail: "d" }]);
    await runDrift("run-1");
    expect(finishRun).toHaveBeenCalledWith(
      "run-1",
      "done",
      [{ kind: "contradiction", detail: "d" }],
      null,
    );
  });

  it("passes the run's queuer through to checkContradictions for attribution", async () => {
    checkContradictions.mockResolvedValueOnce([]);
    await runDrift("run-5");
    expect(checkContradictions).toHaveBeenCalledWith(undefined, "Ilse Beek");
  });

  it("finishes 'degraded' with just the mechanical findings and the reason checkContradictions gave", async () => {
    checkContradictions.mockResolvedValueOnce({ reason: "No model key is connected." });
    await runDrift("run-2");
    expect(finishRun).toHaveBeenCalledWith(
      "run-2",
      "degraded",
      [],
      "No model key is connected.",
    );
  });

  it("marks the run degraded with a generic reason (never leaves it 'running' forever) and rethrows for pg-boss", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const boom = new Error('relation "drift_run" does not exist');
    checkContradictions.mockRejectedValueOnce(boom);
    await expect(runDrift("run-3")).rejects.toThrow(boom);
    expect(finishRun).toHaveBeenCalledWith(
      "run-3",
      "degraded",
      [],
      "The run failed unexpectedly. Check the server logs.",
    );
    spy.mockRestore();
  });
});

describe("the registered job handler", () => {
  it("registers under the drift.detect queue and runs the job's runId", async () => {
    expect(registerJobHandler).toHaveBeenCalledWith("drift.detect", expect.any(Function));
    checkContradictions.mockResolvedValueOnce({ reason: "No model key is connected." });
    const handler = registerJobHandler.mock.calls[0][1] as (
      data: unknown,
    ) => Promise<void>;
    await handler({ runId: "run-4" });
    expect(finishRun).toHaveBeenCalledWith(
      "run-4",
      "degraded",
      [],
      "No model key is connected.",
    );
  });
});
