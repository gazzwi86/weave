// @vitest-environment node
/**
 * DB-free unit tests for the ledger write. `x` is a fake `Executor` matched by
 * SQL substring (the store-test idiom), so what is pinned here is the
 * parameters handed to Postgres, not Postgres's own arithmetic, which 0022's
 * CHECKs and the SQL itself own.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";
import type { AgentPrincipal } from "../mcp/tokens";

import { recordCall } from "./budget";

function fakeExecutor(): Executor {
  const query = vi.fn(() => Promise.resolve({ rows: [] }));
  return { query } as unknown as Executor;
}

const calls = (x: Executor) =>
  (x.query as ReturnType<typeof vi.fn>).mock.calls as [string, unknown[]][];

const CALL = {
  provider: "Ollama",
  model: "qwen2.5-coder:14b",
  tier: "fast" as const,
  inputTokens: 11,
  outputTokens: 7,
  surface: null,
  principal: null,
};

const PRINCIPAL: AgentPrincipal = {
  userId: "u-1",
  role: "reader",
  tokenId: "tok-1",
  label: "drift bot",
};

describe("recordCall", () => {
  it("records provider, model, tier and both token counts", async () => {
    const x = fakeExecutor();
    await recordCall(CALL, x);
    const [sql, params] = calls(x)[0];
    expect(sql).toContain("INSERT INTO ai_call");
    expect(params.slice(0, 5)).toEqual(["Ollama", "qwen2.5-coder:14b", "fast", 11, 7]);
  });

  it("leaves cost to SQL, defaulting an unpriced model to zero", async () => {
    // Unpriced means free, and it means it in the schema — no provider name
    // appears anywhere in the statement that decides it.
    const x = fakeExecutor();
    await recordCall(CALL, x);
    const [sql] = calls(x)[0];
    expect(sql).toContain("COALESCE(input_usd_per_mtok, 0)");
    expect(sql).toContain("COALESCE(output_usd_per_mtok, 0)");
    expect(sql).not.toMatch(/ollama/i);
  });

  it("writes surface and a null principal as null attribution", async () => {
    const x = fakeExecutor();
    await recordCall({ ...CALL, surface: "insights.suggest" }, x);
    const [, params] = calls(x)[0];
    expect(params).toEqual([
      "Ollama",
      "qwen2.5-coder:14b",
      "fast",
      11,
      7,
      "insights.suggest",
      null,
      null,
      null,
    ]);
  });

  it("writes the caller's userId, tokenId and label when a principal is given", async () => {
    const x = fakeExecutor();
    await recordCall({ ...CALL, surface: "drift.detect", principal: PRINCIPAL }, x);
    const [, params] = calls(x)[0];
    expect(params).toEqual([
      "Ollama",
      "qwen2.5-coder:14b",
      "fast",
      11,
      7,
      "drift.detect",
      "u-1",
      "tok-1",
      "drift bot",
    ]);
  });
});
