// @vitest-environment node
/**
 * DB-free unit tests for `openProposal` — no route or MCP tool test exercises this
 * module directly (tools.test.ts mocks store.ts, one layer up), so it was 0%.
 * `internTerm` and `findProposal` are mocked out (both have their own tests) so
 * this exercises only openProposal's own insert + read-back + the "vanished" guard.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";
import type { Proposal } from "../schemas/proposals";

const internTerm = vi.hoisted(() => vi.fn(() => Promise.resolve("graph-1")));
vi.mock("../db/terms", () => ({ internTerm }));

const findProposal = vi.hoisted(() => vi.fn());
vi.mock("../store/proposals", () => ({ findProposal }));

const { openProposal } = await import("./open-proposal");

const fakeExecutor = (): Executor =>
  ({ query: vi.fn(() => Promise.resolve({ rows: [] })) }) as unknown as Executor;

describe("openProposal", () => {
  it("interns a fresh branch IRI, inserts the row, and returns the read-back proposal", async () => {
    const x = fakeExecutor();
    const proposal: Proposal = {
      id: "p1",
      title: "Add oat milk",
      authorId: "Rod Sampera",
      intent: "stock a new SKU",
      openedLabel: "today",
      changeCount: 0,
    } as unknown as Proposal;
    findProposal.mockResolvedValueOnce(proposal);

    const result = await openProposal(
      "Add oat milk",
      "stock a new SKU",
      "Rod Sampera",
      x,
    );

    expect(result).toBe(proposal);
    expect(internTerm).toHaveBeenCalledWith(
      x,
      expect.objectContaining({
        value: expect.stringContaining("urn:weave:branch:") as string,
      }),
    );
    expect(findProposal).toHaveBeenCalledWith(expect.any(String), x);
    const insertCall = (x.query as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      unknown[],
    ];
    expect(insertCall[0]).toContain("INSERT INTO proposal");
    expect(insertCall[1]).toEqual(
      expect.arrayContaining(["Add oat milk", "Rod Sampera", "stock a new SKU"]),
    );
  });

  it("throws rather than silently returning null when the just-inserted row cannot be read back", async () => {
    const x = fakeExecutor();
    findProposal.mockResolvedValueOnce(null);
    await expect(openProposal("t", "i", "a", x)).rejects.toThrow(/vanished on read-back/);
  });
});
