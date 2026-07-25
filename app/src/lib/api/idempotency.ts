/**
 * Idempotency-Key replay (§8: the mutating routes advertise safe retries). Same key
 * on the same route -> the STORED response is replayed with an
 * `idempotency-replayed: true` header, so a retry can never apply a second time.
 *
 * Backed by `idempotency_replay` in Postgres (migration 0004), not a per-process
 * Map. The Map was a promise the deployment could not keep — a restart forgot every
 * key and a second container never knew them — while the OpenAPI document advertises
 * safe retries with no such caveat. Deleting the feature would have withdrawn a
 * published contract, so it moved to the one place both processes can see.
 */
import { getPool, type Executor } from "../db/pool";

const LOOKUP_SQL = `SELECT status, body FROM idempotency_replay WHERE instance = $1 AND key = $2`;

// A concurrent first-and-retry pair races here: both may find nothing and both may
// insert. DO NOTHING makes the loser a no-op rather than an error — the stored
// response is the one that got there first, which is exactly the guarantee.
const STORE_SQL = `
  INSERT INTO idempotency_replay (instance, key, status, body)
  VALUES ($1, $2, $3, $4)
  ON CONFLICT (instance, key) DO NOTHING`;

export async function idempotencyLookup(
  instance: string,
  key: string | null,
  x: Executor = getPool(),
): Promise<Response | null> {
  if (key === null) return null;
  const { rows } = await x.query<{ status: number; body: unknown }>(LOOKUP_SQL, [
    instance,
    key,
  ]);
  if (rows.length === 0) return null;
  const hit = rows[0];
  return Response.json(hit.body, {
    status: hit.status,
    headers: { "idempotency-replayed": "true" },
  });
}

export async function idempotencyStore(
  instance: string,
  key: string | null,
  status: number,
  body: unknown,
  x: Executor = getPool(),
): Promise<void> {
  if (key === null) return;
  await x.query(STORE_SQL, [instance, key, status, JSON.stringify(body)]);
}

/** Test hook: drops every stored replay. */
export async function resetIdempotency(x: Executor = getPool()): Promise<void> {
  await x.query("DELETE FROM idempotency_replay");
}
