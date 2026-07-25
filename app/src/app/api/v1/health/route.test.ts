// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { jsonOf } from "@/lib/api/test-utils";

import { GET } from "./route";

afterEach(() => {
  vi.unstubAllEnvs();
});

interface Health {
  status: string;
  chaos: { mode: string; seeded: boolean; rates: { latency: number } | null };
}

describe("GET /api/v1/health", () => {
  it("reports ok + chaos off by default", async () => {
    const body = await jsonOf<Health>(GET());
    expect(body.status).toBe("ok");
    expect(body.chaos.mode).toBe("off");
    expect(body.chaos.rates).toBeNull();
  });

  it("reports the active chaos mode and rates", async () => {
    vi.stubEnv("CHAOS", "high");
    vi.stubEnv("CHAOS_SEED", "s1");
    const body = await jsonOf<Health>(GET());
    expect(body.chaos.mode).toBe("high");
    expect(body.chaos.seeded).toBe(true);
    expect(body.chaos.rates?.latency).toBeGreaterThan(0);
  });
});
