// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { jsonOf } from "@/lib/api/test-utils";

import { GET, projectionGap } from "./route";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock("@/lib/sparql/projection");
  vi.resetModules();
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
    diverged: boolean;
  };
}

describe("projectionGap", () => {
  it("reports ordinary lag when applied trails latest", () => {
    expect(projectionGap("967", "933")).toEqual({ lag: 34, diverged: false });
  });

  it("reports zero lag, not diverged, when caught up", () => {
    expect(projectionGap("100", "100")).toEqual({ lag: 0, diverged: false });
  });

  // The bug this whole change exists to fix: a reseeded database with a stale
  // in-memory watermark used to report `lag: -34`, which reads as "nearly caught up"
  // when it means "serving triples Postgres no longer has".
  it("reports diverged, never a negative lag, when applied outruns latest", () => {
    expect(projectionGap("933", "967")).toEqual({ lag: null, diverged: true });
  });
});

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
  it.skipIf(process.env.DATABASE_URL)(
    "is 503 and names the fault with no database",
    async () => {
      const res = await GET();
      expect(res.status).toBe(503);
      const body = await jsonOf<Health>(res);
      expect(body.status).toBe("ok"); // liveness: the process itself is fine
      expect(body.ready).toBe(false);
      expect(body.db.ok).toBe(false);
      expect(body.db.error).toContain("DATABASE_URL");
      expect(body.projection.lag).toBeNull();
    },
  );

  // Reproduces the reported bug end-to-end: a store whose watermark cites a version
  // Postgres no longer has (a `migrate --reset && pnpm seed` underneath a live
  // process). `appliedVersion` is mocked to stand in for that stale watermark — the
  // real trigger is a destructive DB reset, not something a shared test database
  // should perform on every run — but everything downstream (probe, GET, status code)
  // is real. Runs before the next test, which ends the process-wide pool.
  //
  // ponytail: mocking out the whole `sparql/projection` module (not just
  // `appliedVersion`) works because route.ts's GET path never calls `tick`/`bootstrap` —
  // only `probe()` does, and only through `appliedVersion`. Ceiling: this test doesn't
  // exercise the real reset trigger, only its effect on the watermark comparison.
  // Upgrade path: a DB-reset fixture if `migrate --reset` behavior itself needs coverage.
  it.skipIf(!process.env.DATABASE_URL)(
    "is 503 and reports diverged, not negative lag, when applied outruns latest",
    async () => {
      vi.doMock("@/lib/sparql/projection", () => ({ appliedVersion: () => "999999999" }));
      const { GET: freshGET } = await import("./route");

      const res = await freshGET();
      const body = await jsonOf<Health>(res);
      expect(res.status).toBe(503);
      expect(body.ready).toBe(false);
      expect(body.db.ok).toBe(true);
      expect(body.projection.diverged).toBe(true);
      expect(body.projection.lag).toBeNull();
      expect(body.projection.applied).toBe("999999999");
    },
  );

  it.skipIf(!process.env.DATABASE_URL)(
    "reports projection lag against change_log",
    async () => {
      const body = await jsonOf<Health>(await GET());
      const { getPool } = await import("@/lib/db/pool");
      await getPool().end(); // the route opened it; nothing else in this file needs it

      expect(body.db.ok).toBe(true);
      // A test process never runs projectBoot, so its store is empty at version 0 and the
      // lag is the whole log — which is the point: the number is per-instance, not shared.
      expect(body.projection.applied).toBe("0");
      expect(body.projection.lag).toBe(Number(body.projection.latest));
    },
  );
});
