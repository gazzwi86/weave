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
  ready: boolean;
  db: { ok: boolean; error?: string };
  projection: {
    bootstrap: string;
    latest: string | null;
    applied: string | null;
    lag: number | null;
  };
}

describe("GET /api/v1/health", () => {
  it("reports ok + chaos off by default", async () => {
    const body = await jsonOf<Health>(await GET());
    expect(body.status).toBe("ok");
    expect(body.chaos.mode).toBe("off");
    expect(body.chaos.rates).toBeNull();
  });

  it("reports the active chaos mode and rates", async () => {
    vi.stubEnv("CHAOS", "high");
    vi.stubEnv("CHAOS_SEED", "s1");
    const body = await jsonOf<Health>(await GET());
    expect(body.chaos.mode).toBe("high");
    expect(body.chaos.seeded).toBe(true);
    expect(body.chaos.rates?.latency).toBeGreaterThan(0);
  });

  // The failure this endpoint exists to make visible: an instance that cannot reach
  // Postgres must SAY so and must not be 200, or a load balancer keeps sending it reads.
  it.skipIf(process.env.DATABASE_URL)("is 503 and names the fault with no database", async () => {
    const res = await GET();
    expect(res.status).toBe(503);
    const body = await jsonOf<Health>(res);
    expect(body.status).toBe("ok"); // liveness: the process itself is fine
    expect(body.ready).toBe(false);
    expect(body.db.ok).toBe(false);
    expect(body.db.error).toContain("DATABASE_URL");
    expect(body.projection.lag).toBeNull();
  });

  it.skipIf(!process.env.DATABASE_URL)("reports projection lag against change_log", async () => {
    const body = await jsonOf<Health>(await GET());
    const { getPool } = await import("@/lib/db/pool");
    await getPool().end(); // the route opened it; nothing else in this file needs it

    expect(body.db.ok).toBe(true);
    // A test process never runs projectBoot, so its store is empty at version 0 and the
    // lag is the whole log — which is the point: the number is per-instance, not shared.
    expect(body.projection.applied).toBe("0");
    expect(body.projection.lag).toBe(Number(body.projection.latest));
  });
});
