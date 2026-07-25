/**
 * Idempotency-Key replay over a Map, for tests that run with no database.
 * `vitest.config.ts` aliases `@/lib/api/idempotency` here; the real module is
 * Postgres-backed (migration 0004) and is exercised by `pnpm e2e`.
 */
const cache = new Map<string, { status: number; body: unknown }>();

export function idempotencyLookup(
  instance: string,
  key: string | null,
): Promise<Response | null> {
  const hit = key === null ? undefined : cache.get(`${instance}:${key}`);
  if (hit === undefined) return Promise.resolve(null);
  return Promise.resolve(
    Response.json(hit.body, {
      status: hit.status,
      headers: { "idempotency-replayed": "true" },
    }),
  );
}

export function idempotencyStore(
  instance: string,
  key: string | null,
  status: number,
  body: unknown,
): Promise<void> {
  if (key !== null) cache.set(`${instance}:${key}`, { status, body });
  return Promise.resolve();
}

export function resetIdempotency(): Promise<void> {
  cache.clear();
  return Promise.resolve();
}
