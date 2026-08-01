// @vitest-environment node
/**
 * DB-free unit tests for the money path. `x` is a fake `Executor` matched by SQL
 * substring (the store-test idiom), so what is pinned here is the DECISIONS —
 * refuse / warn / stay out of the way — and the parameters handed to Postgres,
 * not Postgres's own arithmetic, which 0022's CHECKs and the SQL itself own.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

import { BudgetExceededError, checkBudget, recordCall } from "./budget";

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

const calls = (x: Executor) =>
  (x.query as ReturnType<typeof vi.fn>).mock.calls as [string, unknown[]][];

const state = (over: Record<string, unknown> = {}) => ({
  enabled: true,
  hard_stop: true,
  alert_at_pct: "80",
  cap: 500,
  spend: 100,
  over_cap: false,
  over_alert: false,
  ...over,
});

const budgetRow = (over: Record<string, unknown> = {}): [string, Handler][] => [
  ["FROM ai_budget b", () => ({ rows: [state(over)] })],
];

const CALL = {
  provider: "Ollama",
  model: "qwen2.5-coder:14b",
  tier: "fast" as const,
  inputTokens: 11,
  outputTokens: 7,
};

describe("checkBudget", () => {
  it("refuses loudly when the cap is spent and the hard stop is on", async () => {
    const x = fakeExecutor(budgetRow({ over_cap: true, spend: 512.5 }));
    await expect(checkBudget(x)).rejects.toThrow(BudgetExceededError);
    await expect(checkBudget(x)).rejects.toThrow(
      /this month's spend \(\$512\.50\) has reached the workspace budget of \$500\.00/,
    );
  });

  it("lets the call through when the cap is spent but the hard stop is off", async () => {
    const x = fakeExecutor(budgetRow({ over_cap: true, hard_stop: false }));
    await expect(checkBudget(x)).resolves.toMatchObject({ over_cap: true });
  });

  it("does not enforce at all while budgeting is disabled", async () => {
    // The all-local (Ollama) deployment: no cap, no alert, nothing blocks —
    // even though `over_cap` would be true if anyone were looking.
    const x = fakeExecutor(budgetRow({ enabled: false, over_cap: true, cap: null }));
    await expect(checkBudget(x)).resolves.toBeNull();
  });

  it("does not enforce when no budget row exists", async () => {
    await expect(checkBudget(fakeExecutor())).resolves.toBeNull();
  });
});

describe("recordCall", () => {
  it("records provider, model, tier and both token counts", async () => {
    const x = fakeExecutor();
    await recordCall(null, CALL, x);
    const [sql, params] = calls(x)[0];
    expect(sql).toContain("INSERT INTO ai_call");
    expect(params).toEqual(["Ollama", "qwen2.5-coder:14b", "fast", 11, 7]);
  });

  it("leaves cost to SQL, defaulting an unpriced model to zero", async () => {
    // Unpriced means free, and it means it in the schema — no provider name
    // appears anywhere in the statement that decides it.
    const x = fakeExecutor();
    await recordCall(null, CALL, x);
    const [sql] = calls(x)[0];
    expect(sql).toContain("COALESCE(input_usd_per_mtok, 0)");
    expect(sql).toContain("COALESCE(output_usd_per_mtok, 0)");
    expect(sql).not.toMatch(/ollama/i);
  });

  it("raises a budget alert on the call that crosses the alert threshold", async () => {
    const x = fakeExecutor([
      ["FROM ai_budget b", () => ({ rows: [state({ over_alert: true, spend: 410 })] })],
      ["FROM notification_preference", () => ({ rows: [{ "?column?": 1 }] })],
    ]);
    await recordCall(state({ over_alert: false }), CALL, x);
    const insert = calls(x).find(([sql]) => sql.includes("INSERT INTO notification"));
    expect(insert?.[1]).toEqual(expect.arrayContaining(["AI budget at 82%", "budget"]));
  });

  it("stays silent once the threshold has already been crossed", async () => {
    // Otherwise every remaining call this month re-posts the same warning.
    const x = fakeExecutor([
      ["FROM ai_budget b", () => ({ rows: [state({ over_alert: true })] })],
      ["FROM notification_preference", () => ({ rows: [{ "?column?": 1 }] })],
    ]);
    await recordCall(state({ over_alert: true }), CALL, x);
    expect(calls(x).some(([sql]) => sql.includes("INSERT INTO notification"))).toBe(
      false,
    );
  });

  it("raises nothing while budgeting is disabled", async () => {
    const x = fakeExecutor([
      ["FROM ai_budget b", () => ({ rows: [state({ over_alert: true })] })],
      ["FROM notification_preference", () => ({ rows: [{ "?column?": 1 }] })],
    ]);
    await recordCall(null, CALL, x);
    expect(calls(x)).toHaveLength(1);
  });
});
