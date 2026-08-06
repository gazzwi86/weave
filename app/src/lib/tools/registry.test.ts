/**
 * `runTool` is the one gate both adapters share (mcp/tools.ts, ai/tools.ts).
 * This test pins the part of it neither adapter's own suite exercises: the
 * write-tool invariant defect 1 of T8 closes (council remediation,
 * .claude/plans/council-remediation.md). Everything else about `runTool`
 * (the identity check, the `can()` permission check) is already covered
 * end-to-end by mcp/tools.test.ts and ai/tools.test.ts.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";
import type { AgentPrincipal } from "../mcp/tokens";

import { runTool, type AnyTool, type ToolResult } from "./registry";

const PRINCIPAL: AgentPrincipal = {
  userId: "u1",
  role: "owner",
  tokenId: "t1",
  label: "l",
};

const fakeExecutor = {} as Executor;

describe("runTool", () => {
  it("refuses a write tool declared with no permission, before running it — the structural gap mcp/tools.ts had no explicit check for", async () => {
    const run = vi.fn((): Promise<ToolResult> =>
      Promise.resolve({ ok: true, value: "should never run" }),
    );
    // Cast past the type system: `AnyTool`'s discriminated union forbids this
    // shape at compile time (access:"write" now requires a non-null permission),
    // but the runtime guard is what actually stops a misconfigured or
    // dynamically built tool from reaching state-changing code with no rank
    // requirement — the exact "reached over the wire with no stronger check"
    // gap that existed because only ai/tools.ts's assertModelTool ever looked
    // at `access` at all; mcp/tools.ts trusted the registry blindly.
    const badWriteTool = {
      description: "malformed on purpose",
      access: "write",
      permission: null,
      inputSchema: {},
      run,
    } as unknown as AnyTool;

    const result = await runTool(
      badWriteTool,
      {},
      {
        principal: PRINCIPAL,
        x: fakeExecutor,
      },
    );

    expect(result.ok).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });
});
