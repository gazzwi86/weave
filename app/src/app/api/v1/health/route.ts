import { CHAOS_RATES, chaosMode } from "@/lib/chaos";
import { bootState } from "@/lib/sparql/sync";

/**
 * Health has to be able to see the two ways this process serves WRONG answers at 200 OK:
 * Postgres gone, and an oxigraph projection that is behind or never finished loading.
 * A liveness stub that always says "ok" is exactly the monitor that cannot report either.
 */
const LATEST = `SELECT COALESCE(max(version), 0)::text AS latest FROM change_log`;

interface Probe {
  db: { ok: boolean; error?: string };
  /** Highest change_log version, and the highest THIS process has projected into oxigraph. */
  latest: string | null;
  applied: string | null;
  /** Versions this process is behind by. 0 is fresh; null is "could not tell". */
  lag: number | null;
}

/**
 * One probe, one try/catch. Dynamic imports for the same reason sync.ts uses them —
 * oxigraph is WASM and pg is Node-only, and a runtime that cannot load either must
 * still be able to answer this endpoint. The DB query runs FIRST so a process with no
 * DATABASE_URL reports `db.ok: false` without ever loading the WASM module.
 */
async function probe(): Promise<Probe> {
  try {
    const { getPool } = await import("@/lib/db/pool");
    const { rows } = await getPool().query<{ latest: string }>(LATEST);
    const latest = rows[0].latest;
    const { getStore } = await import("@/lib/sparql/store");
    const { appliedVersion } = await import("@/lib/sparql/projection");
    const applied = appliedVersion(getStore());
    return {
      db: { ok: true },
      latest,
      applied,
      lag: Number(BigInt(latest) - BigInt(applied)),
    };
  } catch (error) {
    return {
      db: { ok: false, error: error instanceof Error ? error.message : String(error) },
      latest: null,
      applied: null,
      lag: null,
    };
  }
}

/**
 * GET /api/v1/health — liveness + active chaos mode + readiness (.SPEC.md §8).
 *
 * `status` stays "ok" whenever the process is alive: §8 calls this the liveness
 * indicator and existing callers read it as one. Readiness is the new `db`/`projection`
 * block beside it.
 *
 * WHY LAG DOES NOT MAKE THIS NON-200. There is no poll timer: `projectWrite` ticks only
 * on a write this process served, `projectBoot` runs once. So a replica that has served
 * no writes lags BY DESIGN, and 503-on-lag would not flap — it would remove every idle
 * replica in the fleet, permanently. The lag number is reported so an operator can alert
 * on it with a threshold they choose; it does not gate traffic.
 *
 * WHAT DOES make it 503: this process cannot reach Postgres, or its cold load has not
 * finished (or gave up). Both are per-instance, neither oscillates — bootstrap goes
 * loading→ready once per process — and both mean this instance answers from a store
 * that is empty or arbitrary. That is precisely the case a load balancer should skip,
 * and it is the compounding defect behind the bounded 10s boot budget in sync.ts.
 */
export async function GET(): Promise<Response> {
  const mode = chaosMode();
  const { db, ...projection } = await probe();
  const bootstrap = bootState();
  const ready = db.ok && bootstrap === "ready";
  return Response.json(
    {
      status: "ok",
      chaos: {
        mode,
        seeded: Boolean(process.env.CHAOS_SEED),
        rates: mode === "off" ? null : CHAOS_RATES[mode],
      },
      ready,
      db,
      projection: { bootstrap, ...projection },
    },
    { status: ready ? 200 : 503 },
  );
}
