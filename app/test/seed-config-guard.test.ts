/**
 * Regression test for the bug where `pnpm seed` (run by the compose `seed` service
 * on every `docker compose up --build`) reasserted fixture rows over live AI
 * provider configuration a user had already set through the UI — see scripts/seed.mjs
 * `seedModels`. Real end-to-end proof (scratch Postgres database, mutate config,
 * reseed, assert survival) lives outside this suite; this unit test only pins the
 * in-process guard: `seedModels` must check once, up front, whether `ai_provider`
 * already has a row, and skip every write to `ai_provider` / `provider_model` /
 * `model_tier` / `ai_budget` when it does.
 */
import { describe, expect, it } from "vitest";

import { seedModels } from "../scripts/seed.mjs";

const models = {
  providers: [
    { name: "Anthropic", status: "connected", latencyMs: 40, models: ["claude-fable-5"] },
  ],
  tiers: {
    high: { hint: "reasoning", selected: "claude-fable-5" },
    fast: { hint: "quick", selected: "claude-fable-5" },
  },
  budget: { enabled: false, monthlyCapUsd: 100, alertAtPct: 80, hardStop: false },
};

/** A fake Executor that records every SQL statement it is asked to run. */
function fakeExecutor(guardHasRows: boolean) {
  const statements: string[] = [];
  return {
    statements,
    query: async (sql: string) => {
      statements.push(sql);
      if (sql.includes("SELECT 1 FROM ai_provider")) {
        return { rows: guardHasRows ? [{ "?column?": 1 }] : [] };
      }
      return { rows: [] };
    },
  };
}

describe("seedModels — runtime config guard", () => {
  it("seeds ai_provider/provider_model/model_tier/ai_budget on an empty database", async () => {
    const x = fakeExecutor(false);
    await seedModels(x, models);
    expect(x.statements.some((s) => s.includes("INSERT INTO ai_provider"))).toBe(true);
    expect(x.statements.some((s) => s.includes("INSERT INTO provider_model"))).toBe(true);
    expect(x.statements.some((s) => s.includes("INSERT INTO model_tier"))).toBe(true);
    expect(x.statements.some((s) => s.includes("INSERT INTO ai_budget"))).toBe(true);
  });

  it("touches nothing once ai_provider already has a row (config left to the user)", async () => {
    const x = fakeExecutor(true);
    await seedModels(x, models);
    expect(x.statements).toEqual(["SELECT 1 FROM ai_provider LIMIT 1"]);
  });
});
