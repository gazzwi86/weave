/**
 * Where the projection gets called from: once at boot, once after every quad write.
 *
 * oxigraph is a derived read cache and is never authoritative (.SPEC.md §7), so
 * every entry point here DEGRADES rather than dies — a failed projection means
 * SPARQL answers are stale, while a thrown one would mean the write that triggered
 * it looks like it failed after it had already committed. Postgres still has the
 * quads either way, and the next `bootstrap()` rebuilds the store from them.
 *
 * The imports are dynamic for the same reason: oxigraph is a WASM module, and a
 * runtime that cannot load it must degrade to "no SPARQL", not to "no app".
 */
import { getPool } from "../db/pool";

/** Milliseconds boot will wait for the cold load before letting the server serve. */
const BOOT_BUDGET_MS = 10_000;

/**
 * How the cold load went, for `/api/v1/health`. Three states, not a boolean: the boot
 * budget lets the server start while `bootstrap` is still loading, and `projectBoot`
 * swallows failures, so "still filling" and "gave up, the store is whatever it is" are
 * different answers and only one of them ever resolves itself.
 */
export type BootState = "loading" | "ready" | "failed";

// globalThis, like the store and the pool: a dev hot reload must not reset this to
// "loading" for a process that finished loading three edits ago.
const globalForBoot = globalThis as { weaveBootState?: BootState };

export function bootState(): BootState {
  return globalForBoot.weaveBootState ?? "loading";
}

async function project(cold: boolean): Promise<void> {
  const { getStore } = await import("./store");
  const { bootstrap, tick } = await import("./projection");
  const run = cold ? bootstrap : tick;
  await run(getPool(), getStore());
}

/**
 * The ledger's graph twin (.SPEC.md §7, "relational write path, graph read path"):
 * every `provenance` row that predates this mechanism — the whole seeded ledger — as
 * PROV-O in `urn:weave:graph:prov`. Idempotent (ON CONFLICT DO NOTHING, so a re-run
 * writes no change_log rows), and BEFORE the cold load so one pass picks it up.
 *
 * ponytail: a full scan on every boot. Ceiling is the ledger's size; upgrade path if it
 * ever gets long is a `WHERE seq > (highest projected seq)` on the same function.
 */
async function projectLedger(): Promise<void> {
  const { projectProvenance } = await import("../store/provenance");
  await projectProvenance(getPool());
}

/** Fire-and-forget: log the failure, never propagate it. */
function swallow(what: string, error: unknown): void {
  // Constant format string, values as arguments: a message forged out of an error
  // string cannot rewrite the log line (semgrep unsafe-formatstring).
  console.warn("[sparql] projection step failed, answers may be stale:", what, error);
}

/**
 * Brings the store up to date after a quad write. Awaited by the caller so a read
 * that follows its own write sees it, but a failure only costs freshness.
 */
export async function projectWrite(): Promise<void> {
  try {
    await project(false);
  } catch (error) {
    swallow("tick", error);
  }
}

/**
 * Boot: loads the store from Postgres. Bounded, because `register()` runs before
 * the server accepts requests — past the budget the load carries on in the
 * background and the app starts serving with a store that is still filling.
 */
export async function projectBoot(): Promise<void> {
  const loaded = projectLedger()
    .catch((error: unknown) => {
      // A ledger that cannot be projected costs SPARQL-visible provenance, not the app.
      swallow("provenance projection", error);
    })
    .then(() => project(true))
    .then(
      () => {
        globalForBoot.weaveBootState = "ready";
      },
      (error: unknown) => {
        globalForBoot.weaveBootState = "failed";
        swallow("bootstrap", error);
      },
    );
  const budget = new Promise<void>((resolve) => setTimeout(resolve, BOOT_BUDGET_MS));
  await Promise.race([loaded, budget]);
}
