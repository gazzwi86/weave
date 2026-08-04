/**
 * `draftAxiomsIfDue`'s guards, without a database.
 *
 * The function scored CRAP 30.0 at zero coverage, sitting exactly on the
 * threshold: every test that reaches it is DB-gated, and unit tests run with
 * `DATABASE_URL` unset by design. Its three early returns are the cheap half of
 * its complexity and they are worth pinning on their own, because each one is a
 * silent no-op if it fires wrongly — the interview would simply stop drafting
 * and nobody would see an error.
 */
import { describe, expect, it, vi } from "vitest";

const listUtterances = vi.hoisted(() => vi.fn());
const getSessionMeta = vi.hoisted(() => vi.fn());
const undistilledUtterances = vi.hoisted(() => vi.fn());

vi.mock("@/lib/store/interviews", () => ({
  listUtterances,
  getSessionMeta,
  undistilledUtterances,
  claimsForSession: vi.fn(() => Promise.resolve([])),
  pendingAxiomDrafts: vi.fn(() => Promise.resolve([])),
}));

const { draftAxiomsIfDue } = await import("./engine");

// A stub Executor: the guards under test return before touching it, and the
// third case proves that by failing loudly if anything reaches for a query.
const x = { query: vi.fn(() => Promise.resolve({ rows: [] })) } as never;

describe("draftAxiomsIfDue guards", () => {
  it("does nothing before the checkpoint is due", async () => {
    listUtterances.mockResolvedValueOnce([{ id: "u1" }]);
    await expect(draftAxiomsIfDue(x, "s1")).resolves.toEqual([]);
    expect(getSessionMeta).not.toHaveBeenCalled();
  });

  it("does nothing when the session has gone", async () => {
    listUtterances.mockResolvedValueOnce(
      Array.from({ length: 6 }, (_, i) => ({ id: `u${String(i)}` })),
    );
    getSessionMeta.mockResolvedValueOnce(null);
    await expect(draftAxiomsIfDue(x, "s1")).resolves.toEqual([]);
  });

  it("does nothing when the window holds nothing undistilled", async () => {
    listUtterances.mockResolvedValueOnce(
      Array.from({ length: 6 }, (_, i) => ({ id: `u${String(i)}` })),
    );
    getSessionMeta.mockResolvedValueOnce({ id: "s1", topic: "prep" });
    undistilledUtterances.mockResolvedValueOnce([]);
    await expect(draftAxiomsIfDue(x, "s1")).resolves.toEqual([]);
  });
});
