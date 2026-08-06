// @vitest-environment node
/**
 * Proves a job can build a valid `ToolContext` — the deliverable the brief asks
 * for. `runTool` (`../tools/registry`) refuses `principal: null`; these tests show
 * a job-resolved principal clears that gate and a still-unresolved one does not.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";
import { GRAPH_TOOLS, runTool } from "../tools/registry";

import { jobPrincipal, resolvePrincipalForUser, SYSTEM_PRINCIPAL } from "./principal";

function fakeExecutor(
  handler: (sql: string, params?: unknown[]) => { rows: unknown[] },
): Executor {
  return {
    query: vi.fn((sql: string, params?: unknown[]) =>
      Promise.resolve(handler(sql, params)),
    ),
  } as unknown as Executor;
}

describe("resolvePrincipalForUser", () => {
  it("resolves the current userId/role for a name recorded at enqueue time", async () => {
    const x = fakeExecutor(() => ({ rows: [{ id: "u-1", role: "contributor" }] }));
    const principal = await resolvePrincipalForUser("Rod Sampera", x);
    expect(principal).toEqual({
      userId: "u-1",
      role: "contributor",
      tokenId: "job",
      label: "job",
    });
  });

  it("returns null for a name with no live membership (removed since enqueue)", async () => {
    const x = fakeExecutor(() => ({ rows: [] }));
    expect(await resolvePrincipalForUser("Nobody", x)).toBeNull();
  });
});

describe("jobPrincipal", () => {
  it("runs as the queuer while they are still a member", async () => {
    const x = fakeExecutor(() => ({ rows: [{ id: "u-1", role: "steward" }] }));
    expect(await jobPrincipal("Rod Sampera", x)).toEqual({
      userId: "u-1",
      role: "steward",
      tokenId: "job",
      label: "job",
    });
  });

  it("falls back to the read-only system principal when the queuer has been removed", async () => {
    const x = fakeExecutor(() => ({ rows: [] }));
    expect(await jobPrincipal("Departed Person", x)).toEqual(SYSTEM_PRINCIPAL);
  });

  it("does not query at all for a run whose row is gone", async () => {
    const query = vi.fn();
    const x = { query } as unknown as Executor;
    expect(await jobPrincipal(null, x)).toEqual(SYSTEM_PRINCIPAL);
    expect(query).not.toHaveBeenCalled();
  });
});

describe("a job-constructed ToolContext against runTool", () => {
  const x = {} as Executor;

  it("is refused with no principal at all — the gap this closes", async () => {
    const result = await runTool(
      GRAPH_TOOLS.search,
      { query: "anything" },
      {
        principal: null,
        x,
      },
    );
    expect(result).toEqual({
      ok: false,
      detail: "Refused: this tool needs a caller identity and this call has none.",
      code: "no_identity",
      retryable: false,
    });
  });

  it("accepts a run-time-resolved human principal for a read tool", async () => {
    const search = vi.spyOn(await import("../mcp/store"), "search").mockResolvedValue([]);
    const resolveX = fakeExecutor(() => ({ rows: [{ id: "u-1", role: "reader" }] }));
    const principal = await resolvePrincipalForUser("Ilse Beek", resolveX);
    expect(principal).not.toBeNull();
    const result = await runTool(
      GRAPH_TOOLS.search,
      { query: "anything" },
      { principal, x },
    );
    expect(result.ok).toBe(true);
    search.mockRestore();
  });

  it("accepts SYSTEM_PRINCIPAL for a read tool", async () => {
    const search = vi.spyOn(await import("../mcp/store"), "search").mockResolvedValue([]);
    const result = await runTool(
      GRAPH_TOOLS.search,
      { query: "anything" },
      { principal: SYSTEM_PRINCIPAL, x },
    );
    expect(result.ok).toBe(true);
    search.mockRestore();
  });

  it("refuses SYSTEM_PRINCIPAL for a write tool — least privilege, read only", async () => {
    const result = await runTool(
      GRAPH_TOOLS.open_proposal,
      { title: "t", intent: "i" },
      { principal: SYSTEM_PRINCIPAL, x },
    );
    expect(result).toEqual({
      ok: false,
      detail: "Refused: role 'reader' does not hold 'graph:stage'.",
      code: "forbidden",
      retryable: false,
    });
  });
});
