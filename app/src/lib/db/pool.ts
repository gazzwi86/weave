/**
 * The one `pg.Pool` for the process, plus the transaction helper everything
 * writeable runs inside.
 *
 * Every query function in this directory takes an `Executor` as its first
 * argument and never reaches for the pool itself. That is what makes
 * `internTerms` + `addQuads` + the `change_log` append share one transaction,
 * and what lets the tests run inside a transaction they roll back.
 */
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";

/** A `Pool` or a `PoolClient` — anything you can run a parameterised query on. */
export interface Executor {
  query<R extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<QueryResult<R>>;
}

// Next.js dev hot-reload re-evaluates modules on every edit, so a module-level
// `const pool = new Pool()` builds a NEW pool per edit and leaks the old one's
// connections until Postgres refuses new ones. globalThis outlives the module
// graph being rebuilt, so the cache survives the reload.
const globalForPg = globalThis as { weavePool?: Pool };

export function getPool(): Pool {
  // Without this guard `new Pool({ connectionString: undefined })` does not fail —
  // pg falls back to libpq's PGHOST/PGUSER/$USER and silently connects somewhere
  // else, surfacing much later as a confusing query error. DATABASE_URL is one of
  // exactly three externals (.SPEC.md §8); a missing one should say so.
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  globalForPg.weavePool ??= new Pool({ connectionString });
  return globalForPg.weavePool;
}

/** Runs `fn` in a transaction; commits on return, rolls back on throw. */
export async function withTransaction<T>(
  fn: (tx: PoolClient) => Promise<T>,
  pool: Pool = getPool(),
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    // A connection that died mid-transaction makes ROLLBACK throw too, and that
    // second error would replace the real cause on the way out. Swallow it: the
    // transaction is already doomed either way, and the caller needs the first error.
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
