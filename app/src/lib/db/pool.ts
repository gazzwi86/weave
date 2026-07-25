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
  globalForPg.weavePool ??= new Pool({ connectionString: process.env.DATABASE_URL });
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
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
