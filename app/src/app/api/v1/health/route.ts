import { CHAOS_RATES, chaosMode } from "@/lib/chaos";
import { bootState } from "@/lib/sparql/sync";

/**
 * Health has to be able to see the two ways this process serves WRONG answers at 200 OK:
 * Postgres gone, and an oxigraph projection that is behind or never finished loading.
 * A liveness stub that always says "ok" is exactly the monitor that cannot report either.
 */
const LATEST = `SELECT COALESCE(max(version), 0)::text AS latest FROM change_log`;

/**
 * Pure, for the same reason `settledBatch` in projection.ts is pure: the one branch
 * whose failure mode is a nonsense number (negative lag) needs to be testable without a
 * database or a live oxigraph store to drive it into the diverged state.
 */
export function projectionGap(
  latest: string,
  applied: string,
): { lag: number | null; diverged: boolean } {
  const gap = BigInt(latest) - BigInt(applied);
  // A negative gap is not "negative lag" — lag cannot be negative, that is a category
  // error (you cannot be behind by -34). It means the watermark cites versions Postgres
  // no longer has: `applied` survived a `migrate --reset` that this process's in-memory
  // store did not. Report it as `diverged`, not as a lag number, so it reads as the
  // distinct failure it is instead of a mild "nearly caught up".
  const diverged = gap < BigInt(0);
  return { lag: diverged ? null : Number(gap), diverged };
}

interface Probe {
  db: { ok: boolean; error?: string };
  /** Highest change_log version, and the highest THIS process has projected into oxigraph. */
  latest: string | null;
  applied: string | null;
  /** Versions this process is behind by. 0 is fresh; null is "could not tell" OR diverged. */
  lag: number | null;
  /**
   * `applied > latest`: this store's watermark cites change_log versions Postgres no
   * longer has (the reset-under-a-live-process case — see the 503 comment on GET below).
   * Never true when `db.ok` is false; there is no watermark comparison to make.
   */
  diverged: boolean;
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
    return { db: { ok: true }, latest, applied, ...projectionGap(latest, applied) };
  } catch (error) {
    return {
      db: { ok: false, error: error instanceof Error ? error.message : String(error) },
      latest: null,
      applied: null,
      lag: null,
      diverged: false,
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
 * finished (or gave up), or its projection is DIVERGED. The first two are per-instance
 * and neither oscillates — bootstrap goes loading→ready once per process — and both mean
 * this instance answers from a store that is empty or arbitrary. That is precisely the
 * case a load balancer should skip, and it is the compounding defect behind the bounded
 * 10s boot budget in sync.ts.
 *
 * DIVERGED joins that list for a different reason than lag, not the same one: ordinary
 * lag is an INCOMPLETE view (real triples, just not all of them yet, and an idle
 * replica staying incomplete forever is expected, see above). Diverged is a WRONG view —
 * this store's watermark cites change_log versions Postgres no longer has, so it may be
 * serving triples that exist nowhere. Incomplete is a matter of degree an operator can
 * choose a threshold for; wrong is not something more time fixes on its own — only a
 * restart (cold full-load) does. A load balancer should remove exactly this replica, the
 * same call it makes for "cannot reach Postgres".
 *
 * ponytail: no auto-heal here even though `dropStore()` + `bootstrap()` (projection.ts)
 * is the exact fix — a full load under this endpoint would turn a liveness probe into a
 * multi-second blocking rebuild of an in-memory store, on every hit, from whichever
 * request happens to notice divergence first, with no lock or debounce, so a fleet of
 * replicas would each do it independently under load. Ceiling: a diverged replica stays
 * diverged (and out of the load balancer) until something restarts it. Upgrade path: a
 * deliberate, single-flight recovery path in sync.ts (triggered once by whichever
 * process observes it), not bolted onto GET /health. Until then, 503 + this field is the
 * honest signal; restarting the container is the documented, verified fix.
 */
export async function GET(): Promise<Response> {
  const mode = chaosMode();
  const { db, ...projection } = await probe();
  const bootstrap = bootState();
  const ready = db.ok && bootstrap === "ready" && !projection.diverged;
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
