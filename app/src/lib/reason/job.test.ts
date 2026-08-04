// @vitest-environment node
/**
 * DB-free unit test for the `reason.run` job handler — mirrors
 * insights/job.test.ts. `executeRun` (run.ts) owns the actual work and has
 * its own tests; this only exercises that the handler unpacks its data and
 * registers under the right queue name.
 */
import { describe, expect, it, vi } from "vitest";

const executeRun = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("./run", () => ({ executeRun }));

const registerJobHandler = vi.hoisted(() => vi.fn());
vi.mock("../jobs/boss", () => ({ registerJobHandler }));

await import("./job");

describe("the registered job handler", () => {
  it("registers under the reason.run queue and forwards runId/graph/requestedBy", async () => {
    expect(registerJobHandler).toHaveBeenCalledWith("reason.run", expect.any(Function));
    const handler = registerJobHandler.mock.calls[0][1] as (
      data: unknown,
    ) => Promise<void>;
    await handler({
      runId: "run-1",
      graph: "urn:weave:graph:main",
      requestedBy: "steward-1",
    });
    expect(executeRun).toHaveBeenCalledWith("run-1", "urn:weave:graph:main", "steward-1");
  });
});
